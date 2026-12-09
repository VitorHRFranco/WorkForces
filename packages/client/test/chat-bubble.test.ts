import { describe, expect, it } from "vitest";
import { BUBBLE_LINE_CHARS, BUBBLE_MAX_LINES, BubbleBoard, bubbleDurationMs, bubbleLines } from "../src/game/chat-bubble";

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("tempo da bolha (#57)", () => {
  it("4 s mais 50 ms por caractere, no máximo 10 s", () => {
    expect(bubbleDurationMs("oi")).toBe(4100);
    expect(bubbleDurationMs("x".repeat(40))).toBe(6000);
    expect(bubbleDurationMs("x".repeat(1000))).toBe(10000);
  });
});

describe("linhas da bolha (#57)", () => {
  it("texto curto numa linha só", () => {
    expect(bubbleLines("bom dia")).toEqual(["bom dia"]);
  });

  it("três linhas exatas não ganham reticências; com mais, a terceira termina em …", () => {
    const word = "palavra"; // 7 + espaço: 3 por linha de 28
    const three = Array.from({ length: 9 }, () => word).join(" ");
    const lines = bubbleLines(three);
    expect(lines).toHaveLength(3);
    expect(lines.at(-1)!.endsWith("…")).toBe(false);
    const more = bubbleLines(`${three} ${three}`);
    expect(more).toHaveLength(BUBBLE_MAX_LINES);
    expect(more.at(-1)!.endsWith("…")).toBe(true);
    for (const line of more) expect(Array.from(line).length).toBeLessThanOrEqual(BUBBLE_LINE_CHARS);
  });

  it("uma palavra enorme quebra no meio e corta em 3 linhas", () => {
    const lines = bubbleLines("a".repeat(1000));
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(Array.from(line).length).toBeLessThanOrEqual(BUBBLE_LINE_CHARS);
    expect(lines.at(-1)!.endsWith("…")).toBe(true);
  });

  it("nunca parte um emoji ao meio", () => {
    for (let pad = 0; pad < 30; pad++) {
      const lines = bubbleLines("x".repeat(pad) + "😀".repeat(120));
      for (const line of lines) {
        expect(LONE_SURROGATE.test(line)).toBe(false);
        expect(Array.from(line).length).toBeLessThanOrEqual(BUBBLE_LINE_CHARS);
      }
    }
  });
});

describe("o que cada pessoa mostra (#57)", () => {
  it("a mensagem vale pelo tempo dela e ganha dos pontinhos; depois, pontinhos ou nada", () => {
    const board = new BubbleBoard();
    board.showMessage(1, "oi", 0);
    expect(board.content(1, true, 4099)).toEqual({ kind: "message", lines: ["oi"] });
    expect(board.content(1, true, 4100)).toEqual({ kind: "typing" });
    expect(board.content(1, false, 4100)).toBeNull();
  });

  it("uma mensagem nova substitui e recomeça o tempo; forget apaga", () => {
    const board = new BubbleBoard();
    board.showMessage(1, "oi", 0);
    board.showMessage(1, "tudo bem?", 3000);
    expect(board.content(1, false, 7000)).toEqual({ kind: "message", lines: ["tudo bem?"] });
    board.forget(1);
    expect(board.content(1, false, 7000)).toBeNull();
    expect(board.content(2, true, 0)).toEqual({ kind: "typing" });
  });
});
