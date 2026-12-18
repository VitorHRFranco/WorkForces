import type { AgentFrame } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { BUILTIN_PATTERNS } from "../src/masking/patterns.js";
import { Mirror, type MirrorMessage, type MirrorOptions } from "../src/mirror/mirror.js";
import { stripAnsi } from "./helpers/ansi.js";

function setup(extra: Partial<MirrorOptions> = {}) {
  const sent: MirrorMessage[] = [];
  let clock = 10_000;
  let accept = true;
  const mirror = new Mirror({
    cols: 40,
    rows: 5,
    patterns: BUILTIN_PATTERNS,
    send: (message) => {
      if (!accept) return false;
      sent.push(message);
      return true;
    },
    now: () => clock,
    settleMs: 0,
    ...extra,
  });
  return {
    mirror,
    sent,
    frames: () => sent.filter((m): m is AgentFrame => m.type === "frame"),
    statuses: () => sent.filter((m) => m.type === "status"),
    advance: (ms: number) => {
      clock += ms;
    },
    rejectNextSends: (value: boolean) => {
      accept = !value;
    },
  };
}

describe("Mirror", () => {
  it("sem visitantes não envia quadros, mas envia o status", async () => {
    const t = setup();
    t.mirror.write("oi");
    await t.mirror.tick();
    expect(t.frames()).toHaveLength(0);
    expect(t.statuses()).toEqual([{ type: "status", state: "working" }]);
  });

  it("o primeiro visitante recebe quadro-chave mascarado", async () => {
    const t = setup();
    t.mirror.write("senha=abcd1234\r\n");
    t.mirror.setViewers(1);
    await t.mirror.tick();
    const [frame] = t.frames();
    expect(frame?.key).toBe(true);
    expect(frame?.lines).toHaveLength(5);
    expect(stripAnsi(frame!.lines[0]![1])).toBe("senha=" + "•".repeat(8));
  });

  it("depois envia só as linhas que mudaram", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    await t.mirror.tick();
    t.mirror.write("\x1b[3;1Hnovo");
    await t.mirror.tick();
    const last = t.frames().at(-1)!;
    expect(last.key).toBe(false);
    expect(last.lines.map(([row, text]) => [row, stripAnsi(text)])).toEqual([[2, "novo"]]);
  });

  it("agrupa várias escritas num quadro só e não repete quadro sem mudança", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    t.mirror.write("a");
    t.mirror.write("b");
    await t.mirror.tick();
    await t.mirror.tick();
    expect(t.frames()).toHaveLength(1);
  });

  it("envio recusado faz o próximo quadro ser quadro-chave", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    await t.mirror.tick();
    t.rejectNextSends(true);
    t.mirror.write("x");
    await t.mirror.tick();
    t.rejectNextSends(false);
    t.mirror.write("y");
    await t.mirror.tick();
    expect(t.frames().at(-1)!.key).toBe(true);
  });

  it("redimensionar enquanto alguém assiste gera quadro-chave com o novo tamanho", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    t.mirror.write("antes");
    await t.mirror.tick();
    t.mirror.resize(30, 4);
    await t.mirror.tick();
    const last = t.frames().at(-1)!;
    expect(last).toMatchObject({ key: true, cols: 30, rows: 4 });
    expect(last.lines).toHaveLength(4);
  });

  it("connectionOpened reenvia o status e exige novo pedido de visitantes", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    await t.mirror.tick();
    t.mirror.connectionOpened();
    expect(t.statuses().at(-1)).toEqual({ type: "status", state: "idle" });
    t.mirror.write("z");
    const before = t.frames().length;
    await t.mirror.tick();
    expect(t.frames()).toHaveLength(before);
    t.mirror.setViewers(1);
    await t.mirror.tick();
    expect(t.frames().at(-1)!.key).toBe(true);
  });

  it("espera a saída do PTY assentar, mas não para sempre", async () => {
    const t = setup({ settleMs: 30, maxDeferMs: 500 });
    t.mirror.setViewers(1);
    t.mirror.write("a");
    await t.mirror.tick();
    expect(t.frames()).toHaveLength(0);
    t.advance(40);
    await t.mirror.tick();
    expect(t.frames()).toHaveLength(1);

    let forcedAt = -1;
    for (let i = 0; i < 60; i++) {
      t.advance(10);
      t.mirror.write(String(i % 10));
      await t.mirror.tick();
      if (forcedAt < 0 && t.frames().length === 2) forcedAt = i;
    }
    expect(forcedAt).toBe(50);
  });

  it("com o agente escrevendo sem parar, a tela ainda atualiza a cada tick (não trava em 2 quadros por segundo)", async () => {
    // Os tempos padrão (settleMs e maxDeferMs sem mudar): o Claude Code redesenha a tela o tempo todo enquanto trabalha.
    const t = setup({ settleMs: undefined });
    t.mirror.setViewers(1);
    await t.mirror.tick();
    const before = t.frames().length;
    for (let ms = 10; ms <= 1_000; ms += 10) {
      t.advance(10);
      t.mirror.write(String(ms % 7));
      if (ms % 100 === 0) await t.mirror.tick(); // o tick padrão é de 100 ms
    }
    expect(t.frames().length - before).toBeGreaterThanOrEqual(8);
  });

  it("a primeira rajada depois de um período quieto também espera assentar", async () => {
    const t = setup({ settleMs: 30, maxDeferMs: 500 });
    t.mirror.setViewers(1);
    await t.mirror.tick();
    expect(t.frames()).toHaveLength(1);
    t.advance(1000);
    t.mirror.write("x");
    await t.mirror.tick();
    expect(t.frames()).toHaveLength(1);
    t.advance(40);
    await t.mirror.tick();
    expect(t.frames()).toHaveLength(2);
  });

  it("erro num tick vai para onError e não rejeita", async () => {
    const errors: unknown[] = [];
    const t = setup({
      onError: (error) => errors.push(error),
      send: (message) => {
        if (message.type === "frame") throw new Error("falhou");
        return true;
      },
    });
    t.mirror.setViewers(1);
    t.mirror.write("a");
    await expect(t.mirror.tick()).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe("falhou");
  });

  it("o painel do app recebe quadro-chave sem visitantes no servidor", async () => {
    const local: MirrorMessage[] = [];
    const t = setup({
      local: (message) => {
        local.push(message);
        return true;
      },
    });
    t.mirror.write("oi");
    t.mirror.setLocalWatching(true);
    await t.mirror.tick();
    const frames = local.filter((m): m is AgentFrame => m.type === "frame");
    expect(frames).toHaveLength(1);
    expect(frames[0]!.key).toBe(true);
    expect(stripAnsi(frames[0]!.lines[0]![1])).toBe("oi");
    expect(t.frames()).toHaveLength(0);
  });

  it("status vai para as duas saídas", async () => {
    const local: MirrorMessage[] = [];
    const t = setup({
      local: (message) => {
        local.push(message);
        return true;
      },
    });
    t.mirror.write("oi");
    await t.mirror.tick();
    expect(t.statuses()).toEqual([{ type: "status", state: "working" }]);
    expect(local).toEqual([{ type: "status", state: "working" }]);
  });

  it("padrões extras passam a mascarar na foto seguinte", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    t.mirror.write("segredo-abc\r\n");
    await t.mirror.tick();
    expect(stripAnsi(t.frames().at(-1)!.lines[0]![1])).toBe("segredo-abc");
    t.mirror.addPatterns([{ name: "teste", regex: /segredo-\w+/dg }]);
    await t.mirror.tick();
    expect(stripAnsi(t.frames().at(-1)!.lines[0]![1])).toBe("•".repeat(11));
  });

  it("stop durante um tick em andamento não envia nada nem lança", async () => {
    const errors: unknown[] = [];
    const t = setup({ onError: (error) => errors.push(error) });
    t.mirror.setViewers(1);
    t.mirror.write("a");
    const pending = t.mirror.tick();
    t.mirror.stop();
    await new Promise((r) => setTimeout(r, 50));
    expect(t.frames()).toHaveLength(0);
    expect(errors).toHaveLength(0);
    await expect(t.mirror.tick()).resolves.toBeUndefined();
    expect(t.frames()).toHaveLength(0);
    void pending;
  });
});
