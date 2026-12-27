import { describe, expect, it } from "vitest";
import { meetingTvs } from "../src/game/meeting-tv";
import { WALL_HINT_MS, hintInView, hintRects, wallHint } from "../src/game/wall-hint";
import { MAPS } from "./fixtures/maps";

describe("o que dá para clicar na parede da sala pisca para quem entra (#150)", () => {
  it("o retângulo acende e apaga três vezes, aos poucos, e some", () => {
    const seen = Array.from({ length: WALL_HINT_MS / 10 + 1 }, (_, index) => wallHint(index * 10, true));
    expect(seen[0]).toBeCloseTo(0);
    expect(seen.at(-1)).toBeCloseTo(0);
    expect(Math.max(...seen)).toBeCloseTo(1);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0);
    // Aos poucos: em 10 ms ele nunca muda muito.
    expect(Math.max(...seen.slice(1).map((alpha, index) => Math.abs(alpha - seen[index]!)))).toBeLessThan(0.05);
    expect(seen.filter((alpha, index) => index > 0 && alpha > 0.5 && seen[index - 1]! <= 0.5)).toHaveLength(3);
    expect(wallHint(WALL_HINT_MS + 1, true)).toBe(0);
    expect(wallHint(-1, true)).toBe(0);
  });

  it("sem as animações, o retângulo aparece parado pelo mesmo tempo", () => {
    expect([0, WALL_HINT_MS / 2, WALL_HINT_MS].map((elapsed) => wallHint(elapsed, false))).toEqual([1, 1, 1]);
    expect(wallHint(WALL_HINT_MS + 1, false)).toBe(0);
  });

  it.each(MAPS)("$file: na sala piscam a TV e o quadro, cada um só num servidor que o tem", ({ map }) => {
    const [tv] = meetingTvs(map);
    const both = hintRects(map, tv!.room, { tv: true, board: true });
    expect(both).toHaveLength(2);
    expect(hintRects(map, tv!.room, { tv: true, board: false })).toEqual([both[0]]);
    expect(hintRects(map, tv!.room, { tv: false, board: true })).toEqual([both[1]]);
    expect(hintRects(map, "outra-sala", { tv: true, board: true })).toEqual([]);
    // Um não encosta no outro: são duas coisas.
    expect(both[0]!.x + both[0]!.width).toBeLessThanOrEqual(both[1]!.x);
  });

  it("começa quando os dois aparecem na tela; se não cabem juntos, quando um aparece", () => {
    const rects = [
      { x: 100, y: 40, width: 60, height: 40 },
      { x: 170, y: 40, width: 60, height: 40 },
    ];
    expect(hintInView(rects, { x: 0, y: 90, width: 400, height: 300 })).toBe(false);
    expect(hintInView(rects, { x: 0, y: 60, width: 400, height: 300 })).toBe(false);
    expect(hintInView(rects, { x: 0, y: 30, width: 200, height: 300 })).toBe(false);
    expect(hintInView(rects, { x: 0, y: 30, width: 400, height: 300 })).toBe(true);
    expect(hintInView(rects, { x: 90, y: 30, width: 100, height: 300 })).toBe(true);
    expect(hintInView([], { x: 0, y: 0, width: 400, height: 300 })).toBe(false);
  });
});
