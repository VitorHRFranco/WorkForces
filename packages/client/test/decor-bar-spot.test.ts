import { describe, expect, it } from "vitest";
import { barSpot } from "../src/decor/bar-spot";

const AREA = { left: 0, right: 1000, top: 80, bottom: 500 };
const BAR = { width: 200, height: 56 };
const NOTE = { width: 240, height: 34 };
const rect = (x0: number, y0: number, width = 80, height = 60) => ({ x0, y0, x1: x0 + width, y1: y0 + height });
const overlaps = (a: { left: number; top: number }, size: { width: number; height: number }, b: ReturnType<typeof rect>) =>
  a.left < b.x1 && b.x0 < a.left + size.width && a.top < b.y1 && b.y0 < a.top + size.height;

describe("a barra ao lado da peça na mão (#127)", () => {
  it("fica embaixo da peça, no meio dela, e o motivo em cima", () => {
    const piece = rect(400, 200);
    const { bar, note } = barSpot(piece, BAR, NOTE, AREA);
    expect(bar).toEqual({ left: 340, top: 274 });
    expect(note).toEqual({ left: 320, top: 156 });
  });

  it("sem espaço embaixo, vai para cima, e o motivo por cima dela", () => {
    const piece = rect(400, 420);
    const { bar, note } = barSpot(piece, BAR, NOTE, AREA);
    expect(bar.top + BAR.height).toBeLessThan(piece.y0);
    expect(note.top + NOTE.height).toBeLessThan(bar.top);
  });

  it("com a peça no alto, o motivo desce para baixo dela, sem cobrir a barra", () => {
    const piece = rect(400, 90);
    const { bar, note } = barSpot(piece, BAR, NOTE, AREA);
    expect(note.top).toBeGreaterThan(piece.y1);
    expect(note.top + NOTE.height).toBeLessThan(bar.top);
  });

  it("em qualquer lugar da tela, as duas ficam à vista, separadas e fora da peça", () => {
    for (let x = -60; x <= 1040; x += 50) for (let y = 0; y <= 560; y += 20) {
      const piece = rect(x, y);
      const { bar, note } = barSpot(piece, BAR, NOTE, AREA);
      const where = `${x},${y}`;
      for (const [at, size] of [[bar, BAR], [note, NOTE]] as const) {
        expect(at.left, where).toBeGreaterThanOrEqual(AREA.left);
        expect(at.left + size.width, where).toBeLessThanOrEqual(AREA.right);
        expect(at.top, where).toBeGreaterThanOrEqual(AREA.top);
        expect(at.top + size.height, where).toBeLessThanOrEqual(AREA.bottom);
        expect(overlaps(at, size, piece), where).toBe(false);
      }
      expect(overlaps(bar, BAR, { x0: note.left, y0: note.top, x1: note.left + NOTE.width, y1: note.top + NOTE.height }), where).toBe(false);
    }
  });

  it("sem motivo, a barra não deixa espaço para ele; e uma peça maior que a tela não a empurra para fora", () => {
    const { bar } = barSpot(rect(400, 200), BAR, null, AREA);
    expect(bar.top).toBe(274);
    const huge = barSpot(rect(-200, -100, 1500, 900), BAR, NOTE, AREA);
    expect(huge.bar.top + BAR.height).toBeLessThanOrEqual(AREA.bottom);
    expect(huge.note.top).toBeGreaterThanOrEqual(AREA.top);
  });
});
