import type { ShareChanged, TerminalMouse } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { RemoteShare, ShareGate } from "../src/share.js";

const BIA = 7;
const CARLA = 8;

function make(label: string | null = "loja", delivered = true) {
  const written: string[] = [];
  const mice: TerminalMouse[] = [];
  const sent: ShareChanged[] = [];
  const logs: string[] = [];
  const changes: (number | null)[] = [];
  const share = new RemoteShare({
    label: () => label,
    write: (data) => written.push(data),
    mouse: (mouse) => mice.push(mouse),
    send: (message) => {
      sent.push(message);
      return delivered;
    },
    log: (message) => logs.push(message),
    onChange: (userId) => changes.push(userId),
  });
  return { share, written, mice, sent, logs, changes };
}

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
