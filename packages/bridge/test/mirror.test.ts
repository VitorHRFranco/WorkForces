import type { AgentFrame } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_PATTERNS } from "../src/masking/patterns.js";
import { Mirror, PACE, type MirrorMessage, type MirrorOptions } from "../src/mirror/mirror.js";
import { SCROLLBACK_LINES } from "../src/screen/headless.js";
import * as snapshots from "../src/screen/snapshot.js";
import { stripAnsi } from "./helpers/ansi.js";

const isFrame = (message: MirrorMessage): message is AgentFrame => message.type === "frame";
const START = 10_000;
/** Tempo de sobra para qualquer quadro pendente sair. */
const SETTLED = 200;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(extra: Partial<MirrorOptions> = {}) {
  const sent: MirrorMessage[] = [];
  const local: MirrorMessage[] = [];
  /** A hora de cada quadro, por destino. */
  const times = { office: [] as number[], panel: [] as number[] };
  let accept = true;
  const mirror = new Mirror({
    cols: 40,
    rows: 5,
    patterns: BUILTIN_PATTERNS,
    send: (message) => {
      if (isFrame(message)) times.office.push(Date.now());
      if (!accept) return false;
      sent.push(message);
      return true;
    },
    local: (message) => {
      if (isFrame(message)) times.panel.push(Date.now());
      local.push(message);
      return true;
    },
    now: () => Date.now(),
    ...extra,
  });
  const frames = () => sent.filter(isFrame);
  return {
    mirror,
    sent,
    local,
    times,
    frames,
    panelFrames: () => local.filter(isFrame),
    statuses: () => sent.filter((m) => m.type === "status"),
    run: (ms: number = SETTLED) => vi.advanceTimersByTimeAsync(ms),
    /** A primeira linha do último quadro do escritório. */
    top: () => stripAnsi(frames().at(-1)!.lines[0]![1]),
    rejectNextSends: (value: boolean) => {
      accept = !value;
    },
  };
}

const gaps = (times: number[]) => times.slice(1).map((at, i) => at - times[i]!);

describe("Mirror", () => {
  it("sem ninguém olhando não tira foto nem manda quadros, mas manda o status", async () => {
    const photo = vi.spyOn(snapshots, "takeSnapshot");
    const t = setup();
    t.mirror.start();
    t.mirror.write("oi");
    await t.run();
    expect(t.frames()).toHaveLength(0);
    expect(t.panelFrames()).toHaveLength(0);
    expect(photo).not.toHaveBeenCalled();
    expect(t.statuses()).toEqual([{ type: "status", state: "working" }]);
    expect(t.local).toEqual([{ type: "status", state: "working" }]);
    t.mirror.stop();
  });

  it("o agente quieto volta a parado", async () => {
    const t = setup();
    t.mirror.start();
    t.mirror.write("oi");
    await t.run(4_000);
    expect(t.statuses().at(-1)).toEqual({ type: "status", state: "idle" });
    t.mirror.stop();
  });

  it("o primeiro visitante recebe quadro-chave mascarado", async () => {
    const t = setup();
    t.mirror.write("senha=abcd1234\r\n");
    t.mirror.setViewers(1);
    await t.run();
    const [frame] = t.frames();
    expect(frame?.key).toBe(true);
    expect(frame?.lines).toHaveLength(5);
    expect(t.top()).toBe("senha=" + "•".repeat(8));
  });

  it("depois envia só as linhas que mudaram", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    await t.run();
    t.mirror.write("\x1b[3;1Hnovo");
    await t.run();
    const last = t.frames().at(-1)!;
    expect(last.key).toBe(false);
    expect(last.lines.map(([row, text]) => [row, stripAnsi(text)])).toEqual([[2, "novo"]]);
  });

  it("agrupa várias escritas num quadro só e não repete quadro sem mudança", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    await t.run();
    t.mirror.write("a");
    t.mirror.write("b");
    await t.run(1_000);
    expect(t.frames()).toHaveLength(2);
  });

  it("tela parada e uma letra: o quadro do dono sai assim que a escrita assenta, sem esperar um relógio (#94)", async () => {
    const t = setup();
    t.mirror.setLocalWatching(true);
    await t.run(1_000);
    const pressedAt = Date.now();
    t.mirror.write("a");
    await t.run();
    expect(t.times.panel.at(-1)! - pressedAt).toBeLessThanOrEqual(PACE.owner.settleMs + 1);
  });

  it("com o agente escrevendo sem parar, a tela anda no ritmo de cada destino, sem travar (#94)", async () => {
    const t = setup();
    t.mirror.setLocalWatching(true);
    t.mirror.setViewers(1);
    await t.run();
    t.times.office.length = t.times.panel.length = 0;
    for (let ms = 0; ms < 1_000; ms += 5) {
      t.mirror.write(String(ms % 7));
      await t.run(5);
    }
    expect(t.times.panel.length).toBeGreaterThanOrEqual(30);
    expect(t.times.office.length).toBeGreaterThanOrEqual(12);
    expect(Math.min(...gaps(t.times.panel))).toBeGreaterThanOrEqual(PACE.owner.minMs - 1);
    expect(Math.min(...gaps(t.times.office))).toBeGreaterThanOrEqual(PACE.viewer.minMs - 1);
    expect(Math.max(...gaps(t.times.panel), ...gaps(t.times.office))).toBeLessThanOrEqual(100);
  });

  it("numa enxurrada, com a fila do terminal sempre cheia, a tela ainda anda", async () => {
    const t = setup();
    t.mirror.setLocalWatching(true);
    await t.run();
    t.times.panel.length = 0;
    // Cada pedaço leva 12 ms para ser lido e chega um a cada 4 ms: sempre há algum na fila.
    const headless = (t.mirror as unknown as { headless: { write(data: string, onParsed?: () => void): void } }).headless;
    const write = headless.write;
    headless.write = (data, onParsed) => write(data, () => void setTimeout(() => onParsed?.(), 12));
    const flood = setInterval(() => t.mirror.write("x"), 4);
    await t.run(1_000);
    expect(t.times.panel.length).toBeGreaterThanOrEqual(10);
    clearInterval(flood);
  });

  it("um colega liberado acelera o escritório, e o fim da permissão volta ao ritmo de quem só assiste (#94)", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    const count = async () => {
      await t.run();
      t.times.office.length = 0;
      for (let ms = 0; ms < 1_000; ms += 5) {
        t.mirror.write(String(ms % 7));
        await t.run(5);
      }
      return Math.min(...gaps(t.times.office));
    };
    t.mirror.setTypist(true);
    const typing = await count();
    expect(typing).toBeGreaterThanOrEqual(PACE.typist.minMs - 1);
    expect(typing).toBeLessThan(PACE.viewer.minMs - 1);
    t.mirror.setTypist(false);
    expect(await count()).toBeGreaterThanOrEqual(PACE.viewer.minMs - 1);
  });

  it("um desenho sincronizado só aparece inteiro, e não segura a tela para sempre", async () => {
    const t = setup();
    t.mirror.setLocalWatching(true);
    await t.run();
    const before = t.panelFrames().length;
    t.mirror.write("\x1b[?2026h\x1b[1;1Hmeio");
    await t.run(60);
    expect(t.panelFrames()).toHaveLength(before);
    t.mirror.write("\x1b[2;1Hfim\x1b[?2026l");
    await t.run(20);
    expect(t.panelFrames().at(-1)!.lines.map(([, text]) => stripAnsi(text))).toEqual(["meio", "fim"]);
    t.mirror.write("\x1b[?2026h\x1b[3;1Hesquecido");
    await t.run(150);
    expect(stripAnsi(t.panelFrames().at(-1)!.lines[0]![1])).toBe("esquecido");
  });

  it.each([
    { who: "quem só assiste", typist: false, gap: 28 },
    { who: "com um colega liberado", typist: true, gap: 18 },
  ])("um segredo que chega em dois pedaços só vai mascarado ao escritório ($who)", async ({ typist, gap }) => {
    const t = setup();
    t.mirror.setTypist(typist);
    t.mirror.setViewers(1);
    await t.run();
    t.mirror.write("ghp_abcdefghijklmnop");
    await t.run(gap);
    t.mirror.write("qrstuvwxyz0123456789\r\n");
    await t.run();
    expect(JSON.stringify(t.sent)).not.toContain("abcdef");
    expect(t.top()).toContain("•••");
  });

  it("com a fila de envio cheia, a tela espera e depois vai só a diferença, sem recomeçar (#94)", async () => {
    let ready = true;
    const t = setup({ ready: () => ready });
    t.mirror.setViewers(1);
    await t.run();
    const before = t.frames().length;
    ready = false;
    t.mirror.write("\x1b[2;1Hum");
    await t.run(500);
    t.mirror.write("\x1b[3;1Hdois");
    await t.run(500);
    expect(t.frames()).toHaveLength(before);
    ready = true;
    await t.run();
    expect(t.frames()).toHaveLength(before + 1);
    expect(t.frames().at(-1)).toMatchObject({ key: false });
    expect(t.frames().at(-1)!.lines.map(([row, text]) => [row, stripAnsi(text)])).toEqual([[1, "um"], [2, "dois"]]);
  });

  it("uma tela repartida em vários quadros sai inteira, mesmo que o primeiro já encha a fila (#94)", async () => {
    let sentFrames = 0;
    const t = setup({ maxFrameBytes: 1_100, ready: () => sentFrames === 0, send: (message) => (isFrame(message) && sentFrames++, true) });
    for (let row = 1; row <= 5; row++) t.mirror.write(`\x1b[${row};1H${String(row).repeat(38)}`);
    await t.run();
    t.mirror.setViewers(1);
    await t.run();
    expect(sentFrames).toBeGreaterThan(1);
  });

  it("pedaço recusado pelo terminal espelhado não trava os próximos quadros", async () => {
    const errors: unknown[] = [];
    const t = setup({ onError: (error) => errors.push(error) });
    t.mirror.setViewers(1);
    await t.run();
    const headless = (t.mirror as unknown as { headless: { write(data: string, onParsed?: () => void): void } }).headless;
    const write = headless.write;
    headless.write = () => {
      throw new Error("fila cheia");
    };
    t.mirror.write("perdido");
    headless.write = write;
    t.mirror.write("final");
    await t.run();
    expect(errors).toHaveLength(1);
    expect(t.top()).toBe("final");
  });

  it("envio recusado: tenta de novo depois de 100 ms, sem girar em falso, e com a tela inteira", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    await t.run();
    t.times.office.length = 0;
    t.rejectNextSends(true);
    t.mirror.write("x");
    await t.run(1_000);
    expect(t.times.office.length).toBeGreaterThanOrEqual(5);
    expect(t.times.office.length).toBeLessThanOrEqual(11);
    t.rejectNextSends(false);
    await t.run();
    expect(t.frames().at(-1)!.key).toBe(true);
    expect(t.top()).toBe("x");
  });

  it("redimensionar enquanto alguém assiste gera quadro-chave com o novo tamanho", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    t.mirror.write("antes");
    await t.run();
    t.mirror.resize(30, 4);
    await t.run();
    const last = t.frames().at(-1)!;
    expect(last).toMatchObject({ key: true, cols: 30, rows: 4 });
    expect(last.lines).toHaveLength(4);
  });

  it("connectionOpened reenvia o status e exige novo pedido de visitantes", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    await t.run();
    t.mirror.connectionOpened();
    expect(t.statuses().at(-1)).toEqual({ type: "status", state: "idle" });
    t.mirror.write("z");
    const before = t.frames().length;
    await t.run();
    expect(t.frames()).toHaveLength(before);
    t.mirror.setViewers(1);
    await t.run();
    expect(t.frames().at(-1)!.key).toBe(true);
  });

  it("erro num envio vai para onError, e o espelho continua", async () => {
    const errors: unknown[] = [];
    let fail = true;
    const seen: MirrorMessage[] = [];
    const t = setup({
      onError: (error) => errors.push(error),
      send: (message) => {
        if (fail && isFrame(message)) throw new Error("falhou");
        seen.push(message);
        return true;
      },
    });
    t.mirror.setViewers(1);
    t.mirror.write("a");
    await t.run();
    expect((errors[0] as Error).message).toBe("falhou");
    fail = false;
    t.mirror.write("b");
    await t.run();
    expect(stripAnsi(seen.filter(isFrame).at(-1)!.lines[0]![1])).toBe("ab");
  });

  it("o painel do app recebe quadro-chave sem visitantes no servidor", async () => {
    const t = setup();
    t.mirror.write("oi");
    t.mirror.setLocalWatching(true);
    await t.run();
    expect(t.panelFrames()).toHaveLength(1);
    expect(t.panelFrames()[0]!.key).toBe(true);
    expect(stripAnsi(t.panelFrames()[0]!.lines[0]![1])).toBe("oi");
    expect(t.frames()).toHaveLength(0);
  });

  it("padrões extras passam a mascarar na foto seguinte", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    t.mirror.write("segredo-abc\r\n");
    await t.run();
    expect(t.top()).toBe("segredo-abc");
    t.mirror.addPatterns([{ name: "teste", regex: /segredo-\w+/dg }]);
    await t.run();
    expect(t.top()).toBe("•".repeat(11));
  });

  it("depois do stop nada sai nem lança", async () => {
    const errors: unknown[] = [];
    const t = setup({ onError: (error) => errors.push(error) });
    t.mirror.setViewers(1);
    t.mirror.write("a");
    t.mirror.stop();
    await t.run();
    expect(t.frames()).toHaveLength(0);
    expect(errors).toHaveLength(0);
  });
});

describe("rolar e clicar pelo painel (#170)", () => {
  const up = (lines: number) => ({ kind: "wheel", lines: -lines, col: 0, row: 0 }) as const;
  const filler = (from: number, n: number) => Array.from({ length: n }, (_, i) => `linha ${from + i}\r\n`).join("");

  /** O dono com o painel aberto, um visitante, e 50 linhas numa tela de 5. */
  async function scrolled() {
    const t = setup();
    t.mirror.setLocalWatching(true);
    t.mirror.setViewers(1);
    t.mirror.write(filler(1, 50));
    await t.run();
    const screens = () => [t.panelFrames().at(-1)!, t.frames().at(-1)!];
    const top = (frame: AgentFrame) => stripAnsi(frame.lines.find(([row]) => row === 0)![1]);
    return { ...t, screens, topOf: top };
  }

  it("a roda rola o histórico para todos, e a tela não se mexe quando chegam linhas novas", async () => {
    const t = await scrolled();
    expect(t.mirror.mouse(up(10))).toBe("");
    await t.run();
    for (const frame of t.screens()) expect([t.topOf(frame), frame.back]).toEqual(["linha 37", 10]);
    t.mirror.write(filler(51, 20));
    await t.run();
    for (const frame of t.screens()) expect([frame.lines, frame.back]).toEqual([[], 30]);
  });

  it("voltar ao fim, digitar e ficar sem ninguém com permissão olhando devolvem a tela ao fim", async () => {
    const t = await scrolled();
    const isAtEnd = async () => {
      await t.run();
      return t.frames().at(-1)!.back === undefined;
    };
    t.mirror.mouse(up(10));
    expect(await isAtEnd()).toBe(false);
    t.mirror.mouse({ kind: "end" });
    expect(await isAtEnd()).toBe(true);

    t.mirror.mouse(up(10));
    t.mirror.typed();
    expect(await isAtEnd()).toBe(true);

    // O dono fecha o painel com um colega liberado: a tela fica onde está até o colega perder a permissão.
    t.mirror.setTypist(true);
    t.mirror.mouse(up(10));
    t.mirror.setLocalWatching(false);
    expect(await isAtEnd()).toBe(false);
    t.mirror.setTypist(false);
    expect(await isAtEnd()).toBe(true);

    t.mirror.setLocalWatching(true);
    t.mirror.mouse(up(10));
    expect(await isAtEnd()).toBe(false);
    t.mirror.setLocalWatching(false);
    expect(await isAtEnd()).toBe(true);
  });

  it("rolar não conta como o agente trabalhando", async () => {
    const t = await scrolled();
    t.mirror.start();
    await t.run(4_000);
    const before = t.statuses().length;
    t.mirror.mouse(up(10));
    await t.run(1_000);
    expect(t.statuses()).toHaveLength(before);
    t.mirror.stop();
  });

  it("com o mouse pedido pelo programa, devolve o que escrever no PTY e não rola nada", async () => {
    const t = await scrolled();
    t.mirror.mouse(up(10));
    t.mirror.write("\x1b[?1003;1006h");
    await t.run();
    expect(t.mirror.mouse({ kind: "click", col: 1, row: 1 })).toBe("\x1b[<0;2;2M\x1b[<0;2;2m");
    await t.run();
    // O programa passou a cuidar do mouse com a tela rolada: ela volta ao fim, que é onde ele recebe o clique.
    expect(t.frames().at(-1)!.back).toBeUndefined();
    expect(t.mirror.mouse(up(3))).toBe("\x1b[<64;1;1M");
    await t.run();
    expect(t.frames().at(-1)!.back).toBeUndefined();
  });

  it("o segredo do histórico sai mascarado nos dois destinos", async () => {
    const t = setup();
    t.mirror.setLocalWatching(true);
    t.mirror.setViewers(1);
    t.mirror.write("senha=abcd1234\r\n" + filler(1, 50));
    await t.run();
    t.mirror.mouse(up(60));
    await t.run();
    for (const frame of [t.panelFrames().at(-1)!, t.frames().at(-1)!]) expect(stripAnsi(frame.lines[0]![1])).toBe("senha=" + "•".repeat(8));
  });

  it("no topo do histórico cheio, um segredo de várias linhas não aparece quando a primeira delas sai", async () => {
    const t = setup();
    t.mirror.setViewers(1);
    // Cada token ocupa duas linhas da tela de 40 colunas.
    const token = "sk-ant-api03-" + "Zq7Wm2Kx9Rt4".repeat(5);
    t.mirror.write(`${token}\r\n`.repeat(1_400));
    await t.run();
    const shown = new Set<string>();
    const look = () => {
      for (const frame of t.frames()) for (const [, text] of frame.lines) shown.add(stripAnsi(text));
    };
    t.mirror.mouse(up(9_999));
    await t.run();
    // Parada lá em cima, a tela é empurrada pelas linhas que saem do histórico, uma a uma.
    for (let i = 0; i < 12; i++) {
      t.mirror.write("mais\r\n");
      await t.run();
      look();
    }
    expect([...shown].filter((text) => text.includes("Zq7Wm2Kx9Rt4"))).toEqual([]);
    expect(t.frames().at(-1)!.back).toBe(SCROLLBACK_LINES);
  });

  it("com a tela já no fim, a saída seguinte não a prende no passado: janela mais larga ou histórico limpo pelo programa", async () => {
    const wide = setup();
    wide.mirror.setLocalWatching(true);
    wide.mirror.write(`${"palavra ".repeat(9)}\r\n`.repeat(6));
    await wide.run();
    wide.mirror.mouse(up(3));
    wide.mirror.resize(120, 5);
    await wide.run();
    wide.mirror.write(filler(1, 40));
    await wide.run();
    expect(wide.panelFrames().at(-1)!.back).toBeUndefined();

    const cleared = await scrolled();
    cleared.mirror.mouse(up(10));
    cleared.mirror.write("\x1b[3J");
    await cleared.run();
    cleared.mirror.write(filler(51, 40));
    await cleared.run();
    for (const frame of cleared.screens()) expect(frame.back).toBeUndefined();
  });
});
