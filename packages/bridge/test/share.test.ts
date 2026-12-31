import type { ShareChanged, TerminalMouse } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { RemoteShare, ShareGate } from "../src/share.js";

const BIA = 7;
const CARLA = 8;

function make(label: string | null = "loja", delivered = true, reaches = true) {
  const written: string[] = [];
  const mice: TerminalMouse[] = [];
  const sent: ShareChanged[] = [];
  const logs: string[] = [];
  const changes: (number | null)[] = [];
  const uses: unknown[] = [];
  const clock = { now: 0 };
  const share = new RemoteShare({
    label: () => label,
    write: (data) => written.push(data),
    mouse: (mouse) => (mice.push(mouse), reaches && mouse.kind === "click"),
    send: (message) => {
      sent.push(message);
      return delivered;
    },
    log: (message) => logs.push(message),
    onChange: (userId) => changes.push(userId),
    onUse: (by) => uses.push([by, written.length]),
    now: () => clock.now,
  });
  return { share, written, mice, sent, logs, changes, uses, clock };
}

describe("quem usou o agente (#172)", () => {
  const click: TerminalMouse = { kind: "click", col: 0, row: 0 };

  it("digitar conta, com o nome que o dono viu, e o aviso sai depois de escrever", () => {
    const { share, uses } = make();
    share.local(BIA, "bia");
    expect(uses).toEqual([]);
    share.remoteInput(BIA, "oi");
    expect(uses).toEqual([[{ userId: BIA, name: "bia" }, 1]]);
  });

  it("quem não está liberado nunca aparece", () => {
    const { share, uses } = make();
    share.remoteInput(CARLA, "x");
    share.local(BIA, "bia");
    share.remoteInput(CARLA, "x");
    share.remoteMouse(CARLA, click);
    share.local(null);
    share.remoteInput(BIA, "x");
    expect(uses).toEqual([]);
  });

  it("o clique que chega ao programa conta; rolar, ou clicar só para focar, não", () => {
    const { share, uses } = make();
    share.local(BIA);
    share.remoteMouse(BIA, { kind: "wheel", lines: -3, col: 0, row: 0 });
    share.remoteMouse(BIA, { kind: "end" });
    expect(uses).toEqual([]);
    share.remoteMouse(BIA, click);
    expect(uses).toEqual([[{ userId: BIA }, 0]]);
    const focus = make("loja", true, false);
    focus.share.local(BIA);
    focus.share.remoteMouse(BIA, click);
    expect(focus.uses).toEqual([]);
  });

  it("uma rajada vira um aviso a cada 2 s, e outra pessoa avisa na hora", () => {
    const { share, uses, clock } = make();
    share.local(BIA);
    for (let i = 0; i < 40; i++) {
      share.remoteInput(BIA, "a");
      clock.now += 100;
    }
    expect(uses).toHaveLength(2);
    share.local(CARLA);
    share.remoteInput(CARLA, "a");
    expect(uses).toHaveLength(3);
  });
});

describe("ShareGate (#73)", () => {
  it("começa sem ninguém; aceita só quem foi liberado; null tira", () => {
    const gate = new ShareGate();
    expect(gate.accept(BIA)).toBe(false);
    gate.set(BIA);
    expect(gate.accept(BIA)).toBe(true);
    expect(gate.accept(CARLA)).toBe(false);
    gate.set(null);
    expect(gate.accept(BIA)).toBe(false);
  });
});

describe("RemoteShare (#73)", () => {
  it("sem share, o remoteInput de bia não chega ao PTY e fica uma linha de recusa no log", () => {
    const { share, written, logs } = make();
    expect(share.remoteInput(BIA, "segredo")).toBe(false);
    expect(written).toEqual([]);
    expect(logs).toEqual([`remote input refused (user ${BIA})`]);
  });

  it("share(bia): escreve o de bia e não o de carla; avisa o servidor e registra sem o que foi digitado", () => {
    const { share, written, sent, logs } = make();
    share.local(BIA, "bia");
    expect(sent).toEqual([{ type: "shareChanged", userId: BIA }]);
    expect(share.remoteInput(BIA, "oi")).toBe(true);
    expect(share.remoteInput(CARLA, "rm -rf /")).toBe(false);
    expect(written).toEqual(["oi"]);
    expect(logs).toEqual(["bia can type in loja", `remote input refused (user ${CARLA})`]);
  });

  it("share(null) e shareRevoked: bia volta a ser recusada; o log diz que ela não pode mais", () => {
    const { share, written, sent, logs } = make();
    share.local(BIA, "bia");
    share.local(null);
    expect(sent.at(-1)).toEqual({ type: "shareChanged", userId: null });
    expect(share.remoteInput(BIA, "x")).toBe(false);
    share.local(BIA, "bia");
    share.revoked();
    expect(share.remoteInput(BIA, "y")).toBe(false);
    expect(written).toEqual([]);
    expect(logs.filter((line) => line === "bia can no longer type in loja")).toHaveLength(2);
    expect(logs.join("\n")).not.toMatch(/\bx\b|\by\b/);
  });

  it("a conexão reabre: começa sem ninguém (o servidor também esqueceu)", () => {
    const { share } = make();
    share.local(BIA, "bia");
    share.reset();
    expect(share.remoteInput(BIA, "z")).toBe(false);
  });

  it("o aviso ao servidor não saiu (fila cheia, sem conexão): a trava volta a fechar", () => {
    const { share, written, logs } = make("loja", false);
    share.local(BIA, "bia");
    expect(share.current).toBeNull();
    expect(share.remoteInput(BIA, "oi")).toBe(false);
    expect(written).toEqual([]);
    expect(logs).toContain("bia can no longer type in loja");
  });

  it("cada mudança da trava vai ao app (o dono vê quem a ponte aceita e pode tirar)", () => {
    const { share, changes } = make();
    share.local(BIA, "bia");
    share.local(BIA, "bia");
    share.revoked();
    share.reset();
    expect(changes).toEqual([BIA, null]);
  });

  it("uma ponte nova começa sem ninguém", () => {
    expect(make().share.remoteInput(BIA, "oi")).toBe(false);
  });

  it("uma rajada recusada vira uma linha só no log até a permissão mudar", () => {
    const { share, logs } = make();
    for (let i = 0; i < 50; i++) share.remoteInput(BIA, "a");
    expect(logs).toHaveLength(1);
    share.local(CARLA, "carla");
    share.remoteInput(BIA, "a");
    expect(logs.at(-1)).toBe(`remote input refused (user ${BIA})`);
    expect(logs).toHaveLength(3);
  });

  it("o mouse passa pela mesma trava: só o de quem o dono liberou agora (#170)", () => {
    const { share, mice, logs } = make();
    const click = { kind: "click", col: 1, row: 1 } as const;
    expect(share.remoteMouse(BIA, click)).toBe(false);
    share.local(BIA, "bia");
    expect(share.remoteMouse(CARLA, { kind: "end" })).toBe(false);
    expect(share.remoteMouse(BIA, click)).toBe(true);
    share.revoked();
    expect(share.remoteMouse(BIA, click)).toBe(false);
    expect(mice).toEqual([click]);
    expect(logs).toEqual([`remote input refused (user ${BIA})`, "bia can type in loja", `remote input refused (user ${CARLA})`, "bia can no longer type in loja", `remote input refused (user ${BIA})`]);
  });

  it("uma rajada recusada da roda vira uma linha só no log (#170)", () => {
    const { share, logs } = make();
    for (let i = 0; i < 50; i++) share.remoteMouse(BIA, { kind: "wheel", lines: 3, col: 0, row: 0 });
    expect(logs).toHaveLength(1);
  });
});
