import type { TerminalMouse } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { SCROLLBACK_LINES, createHeadless } from "../src/screen/headless.js";
import { LOOKBACK_ROWS } from "../src/screen/snapshot.js";
import { MouseEncoder, type MouseTarget } from "../src/screen/mouse.js";

const ESC = "\x1b";
const target = (extra: Partial<MouseTarget> = {}): MouseTarget => ({ mode: "any", sgr: true, alternate: true, appCursor: false, ...extra });
const wheel = (lines: number): TerminalMouse => ({ kind: "wheel", lines, col: 4, row: 2 });
const click: TerminalMouse = { kind: "click", col: 4, row: 2 };
const once = (mouse: TerminalMouse, at: MouseTarget) => new MouseEncoder("linux").bytes(mouse, at);

describe("MouseEncoder: o que o programa recebe do mouse (#170)", () => {
  it("com o mouse pedido, a roda e o clique vão na forma 1006, a partir de 1", () => {
    expect(once(wheel(-3), target())).toBe(`${ESC}[<64;5;3M`);
    expect(once(wheel(3), target())).toBe(`${ESC}[<65;5;3M`);
    expect(once(click, target())).toBe(`${ESC}[<0;5;3M${ESC}[<0;5;3m`);
    for (const mode of ["vt200", "drag"] as const) expect(once(click, target({ mode })), mode).toBe(`${ESC}[<0;5;3M${ESC}[<0;5;3m`);
  });

  it("três linhas valem um passo da roda; os restos se somam e zeram ao virar", () => {
    const encoder = new MouseEncoder("linux");
    expect(encoder.bytes(wheel(-9), target())).toBe(`${ESC}[<64;5;3M`.repeat(3));
    expect(encoder.bytes(wheel(-2), target())).toBe("");
    expect(encoder.bytes(wheel(-1), target())).toBe(`${ESC}[<64;5;3M`);
    expect(encoder.bytes(wheel(-2), target())).toBe("");
    expect(encoder.bytes(wheel(2), target())).toBe("");
    expect(encoder.bytes(wheel(1), target())).toBe(`${ESC}[<65;5;3M`);
  });

  it("sem o 1006, vai a forma antiga, e nada além da coluna 223", () => {
    const old = target({ sgr: false });
    expect(once(wheel(-3), old)).toBe(`${ESC}[M\x60\x25\x23`);
    expect(once(click, old)).toBe(`${ESC}[M\x20\x25\x23${ESC}[M\x23\x25\x23`);
    expect(once({ ...click, col: 222 }, old)).toBe(`${ESC}[M\x20\xff\x23${ESC}[M\x23\xff\x23`);
    expect(once({ ...click, col: 223 }, old)).toBe("");
  });

  it("no Windows vai sempre a 1006: é a que o console entende", () => {
    expect(new MouseEncoder("win32").bytes(click, target({ sgr: false }))).toBe(`${ESC}[<0;5;3M${ESC}[<0;5;3m`);
  });

  it("no modo x10, só o aperto do botão", () => {
    expect(once(click, target({ mode: "x10" }))).toBe(`${ESC}[<0;5;3M`);
    expect(once(wheel(-3), target({ mode: "x10" }))).toBe("");
  });

  it("tela cheia sem mouse (vim, less): uma seta por linha, na forma que o programa pediu; o clique não manda nada", () => {
    const vim = target({ mode: "none" });
    expect(once(wheel(-3), vim)).toBe(`${ESC}[A`.repeat(3));
    expect(once(wheel(2), { ...vim, appCursor: true })).toBe(`${ESC}OB`.repeat(2));
    expect(once(click, vim)).toBe("");
  });

  it("tela comum sem mouse: a roda é do histórico, e o clique não manda nada", () => {
    const shell = target({ mode: "none", alternate: false });
    expect(once(wheel(-3), shell)).toBeNull();
    expect(once(click, shell)).toBe("");
    for (const at of [shell, target()]) expect(once({ kind: "end" }, at)).toBeNull();
  });
});

describe("Headless: o que o programa pediu do mouse (#170)", () => {
  it("acompanha o mouse, a forma 1006, a tela cheia e as setas, e o reset apaga tudo", async () => {
    const headless = createHeadless(40, 5);
    const after = async (data: string) => {
      headless.write(data);
      await headless.flush();
      return headless.mouse();
    };
    expect(headless.mouse()).toEqual({ mode: "none", sgr: false, alternate: false, appCursor: false });
    expect(await after(`${ESC}[?1049h${ESC}[?1000h${ESC}[?1002h${ESC}[?1003h${ESC}[?1006h`)).toEqual({ mode: "any", sgr: true, alternate: true, appCursor: false });
    // O Codex pede os dois numa sequência só.
    expect(await after(`${ESC}[?1003;1006l`)).toMatchObject({ mode: "none", sgr: false });
    expect(await after(`${ESC}[?1003;1006h${ESC}[?1h`)).toMatchObject({ mode: "any", sgr: true, appCursor: true });
    expect(await after(`${ESC}c`)).toEqual({ mode: "none", sgr: false, alternate: false, appCursor: false });
    headless.dispose();
  });

  it("rola o histórico, para nos limites e diz quanto está acima do fim", async () => {
    const headless = createHeadless(40, 24);
    headless.write(Array.from({ length: 300 }, (_, i) => `linha ${i + 1}`).join("\r\n"));
    await headless.flush();
    const top = () => headless.term.buffer.active.getLine(headless.term.buffer.active.viewportY)!.translateToString(true);
    headless.scrollBy(-30);
    expect([headless.back(), top()]).toEqual([30, "linha 247"]);
    headless.scrollBy(-9_999);
    expect([headless.back(), top()]).toEqual([276, "linha 1"]);
    headless.scrollBy(9_999);
    expect(headless.back()).toBe(0);
    headless.scrollBy(-5);
    headless.scrollToEnd();
    expect([headless.back(), top()]).toEqual([0, "linha 277"]);
    headless.dispose();
  });

  it("acima da linha mais antiga que se vê, sempre sobram as que o mascaramento lê", async () => {
    const headless = createHeadless(40, 24);
    headless.write("linha\r\n".repeat(SCROLLBACK_LINES * 2));
    await headless.flush();
    headless.scrollBy(-9_999);
    expect([headless.back(), headless.term.buffer.active.viewportY]).toEqual([SCROLLBACK_LINES, LOOKBACK_ROWS]);
    headless.write("mais\r\n".repeat(50));
    await headless.flush();
    expect([headless.back(), headless.term.buffer.active.viewportY]).toEqual([SCROLLBACK_LINES, LOOKBACK_ROWS]);
    headless.dispose();
  });
});
