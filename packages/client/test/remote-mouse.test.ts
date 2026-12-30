import { TerminalMouse, WHEEL_MAX_LINES } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { REMOTE_MOUSE_MS, RemoteMouse } from "../src/office/remote-mouse";
import { SEND_LIMITS } from "../src/office/send-budget";

const A = "0b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4b";
const B = "1b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4b";
const wheel = (lines: number, col = 0, row = 0): TerminalMouse => ({ kind: "wheel", lines, col, row });
const CLICK: TerminalMouse = { kind: "click", col: 4, row: 5 };

function make() {
  let now = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const sent: [string, TerminalMouse][] = [];
  const mouse = new RemoteMouse(
    (agentId, action) => void sent.push([agentId, action]),
    (fn, ms) => timers.push({ at: now + ms, fn }),
    () => now,
  );
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > until) break;
      timers.shift();
      now = next.at;
      next.fn();
    }
    now = until;
  };
  return { mouse, sent, advance };
}

describe("RemoteMouse (#170)", () => {
  it("o primeiro sai na hora; a rajada se soma numa mensagem só, no lugar mais novo", () => {
    const { mouse, sent, advance } = make();
    mouse.push(A, wheel(3));
    mouse.push(A, wheel(3, 1, 1));
    mouse.push(A, wheel(3, 2, 2));
    expect(sent).toEqual([[A, wheel(3)]]);
    advance(REMOTE_MOUSE_MS);
    expect(sent).toEqual([[A, wheel(3)], [A, wheel(6, 2, 2)]]);
  });

  it("girando sem parar por 2 s, cabe no limite por segundo e nenhuma linha se perde", () => {
    const { mouse, sent, advance } = make();
    for (let i = 0; i < 200; i++) {
      mouse.push(A, wheel(1));
      advance(10);
    }
    advance(1_000);
    expect(sent.length).toBeLessThanOrEqual(2 * SEND_LIMITS.mouse);
    expect(sent.reduce((sum, [, action]) => sum + (action.kind === "wheel" ? action.lines : 0), 0)).toBe(200);
  });

  it("uma rajada enorme fica no limite de uma mensagem; ida e volta se anulam e nada sai", () => {
    const { mouse, sent, advance } = make();
    mouse.push(A, wheel(3));
    for (let i = 0; i < 10; i++) mouse.push(A, wheel(WHEEL_MAX_LINES));
    advance(REMOTE_MOUSE_MS);
    expect(sent.at(-1)).toEqual([A, wheel(WHEEL_MAX_LINES)]);
    expect(TerminalMouse.safeParse(sent.at(-1)![1]).success).toBe(true);
    mouse.push(A, wheel(3));
    mouse.push(A, wheel(-3));
    advance(REMOTE_MOUSE_MS);
    expect(sent).toHaveLength(2);
  });

  it("o clique manda antes a rolagem que esperava, e não espera ele mesmo", () => {
    const { mouse, sent } = make();
    mouse.push(A, wheel(3));
    mouse.push(A, wheel(3));
    mouse.push(A, CLICK);
    expect(sent).toEqual([[A, wheel(3)], [A, wheel(3)], [A, CLICK]]);
  });

  it("voltar ao fim descarta a rolagem que esperava", () => {
    const { mouse, sent, advance } = make();
    mouse.push(A, wheel(-3));
    mouse.push(A, wheel(-3));
    mouse.push(A, { kind: "end" });
    advance(1_000);
    expect(sent).toEqual([[A, wheel(-3)], [A, { kind: "end" }]]);
  });

  it("a permissão acabou, ou o painel mudou de agente: o que esperava não sai", () => {
    const { mouse, sent, advance } = make();
    mouse.push(A, wheel(3));
    mouse.push(A, wheel(3));
    mouse.clear();
    advance(1_000);
    expect(sent).toHaveLength(1);
    mouse.push(A, wheel(1));
    mouse.push(A, wheel(5));
    mouse.push(B, wheel(2));
    advance(1_000);
    expect(sent.slice(1)).toEqual([[A, wheel(1)], [B, wheel(2)]]);
  });
});
