import { describe, expect, it } from "vitest";
import { AgentHello, AgentToApp, AppToAgent, ClientToServer, FrameBody, LIMITS, LocalInfo, ServerToAgent, TerminalMouse, WHEEL_MAX_LINES } from "../src/index.js";

const AGENT = "3f0c8f7e-5d0a-4c57-9a58-0f1d3c6b7a11";
const ok = (mouse: unknown) => TerminalMouse.safeParse(mouse).success;

describe("o mouse no terminal (#170)", () => {
  it("aceita rolar, clicar e voltar ao fim", () => {
    expect(ok({ kind: "wheel", lines: -3, col: 0, row: 0 })).toBe(true);
    expect(ok({ kind: "click", col: 4, row: 2 })).toBe(true);
    expect(ok({ kind: "end" })).toBe(true);
  });

  it("recusa rolagem de nada, grande demais ou quebrada", () => {
    for (const lines of [0, 1.5, WHEEL_MAX_LINES + 1, -WHEEL_MAX_LINES - 1, Number.NaN, "3"]) expect(ok({ kind: "wheel", lines, col: 0, row: 0 }), String(lines)).toBe(false);
    expect(ok({ kind: "wheel", lines: WHEEL_MAX_LINES, col: 0, row: 0 })).toBe(true);
  });

  it("recusa célula fora da maior tela e ação que não existe", () => {
    expect(ok({ kind: "click", col: LIMITS.maxCols, row: 0 })).toBe(false);
    expect(ok({ kind: "click", col: 0, row: LIMITS.maxRows })).toBe(false);
    expect(ok({ kind: "click", col: -1, row: 0 })).toBe(false);
    expect(ok({ kind: "move", col: 0, row: 0 })).toBe(false);
  });

  it("vai do app à ponte, da página ao servidor e do servidor à ponte", () => {
    const mouse = { kind: "click", col: 4, row: 2 };
    expect(AppToAgent.safeParse({ type: "mouse", mouse }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "agentMouse", agentId: AGENT, mouse }).success).toBe(true);
    expect(ServerToAgent.safeParse({ type: "remoteMouse", userId: 7, mouse }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "agentMouse", agentId: AGENT, mouse: { kind: "wheel", lines: 0, col: 0, row: 0 } }).success).toBe(false);
  });

  it("o quadro diz quantas linhas a tela está acima do fim", () => {
    const frame = { seq: 1, key: false, cols: 80, rows: 24, cursor: { x: 0, y: 0, visible: false }, lines: [] };
    expect(FrameBody.parse({ ...frame, back: 30 }).back).toBe(30);
    expect(FrameBody.safeParse({ ...frame, back: -1 }).success).toBe(false);
    expect(FrameBody.parse(frame).back).toBeUndefined();
  });

  it("uma ponte antiga, sem os campos novos, continua valendo", () => {
    const info = { type: "info", agentId: AGENT, label: null, office: null, cols: 80, rows: 24, state: "idle" };
    expect(LocalInfo.parse(info).canMouse).toBeUndefined();
    expect(AgentToApp.safeParse({ ...info, canMouse: true }).success).toBe(true);
    expect(LocalInfo.parse(info).usedBy).toBeUndefined();
    expect(LocalInfo.parse({ ...info, usedBy: { userId: 7, name: "Bia" } }).usedBy).toEqual({ userId: 7, name: "Bia" });
    const hello = { type: "hello", protocol: 2, kind: "agent", agentId: AGENT, label: "loja", cols: 80, rows: 24 };
    expect(AgentHello.parse(hello).canMouse).toBeUndefined();
    expect(AgentHello.parse({ ...hello, canMouse: true }).canMouse).toBe(true);
  });
});
