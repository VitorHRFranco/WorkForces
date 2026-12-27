import { describe, expect, it } from "vitest";
import { besideHand, isPoking, nudgeCursor } from "../src/game/nudge-cursor";

/** Os quadradinhos pintados da imagem do cursor, em pixels da mão, e o ponto em que o clique vale. */
function picture(cursor: string) {
  const [, data, x, y] = /^url\("data:image\/svg\+xml,([^"]+)"\) (\d+) (\d+), pointer$/.exec(cursor)!;
  const svg = decodeURIComponent(data!);
  const cells = new Set<string>();
  for (const [, cx, cy, run] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) for (let step = 0; step < Number(run); step++) cells.add(`${Number(cx) + step},${cy}`);
  const columns = [...cells].map((cell) => Number(cell.split(",")[0]));
  return { svg, cells, left: Math.min(...columns), right: Math.max(...columns), hotspot: { x: Number(x), y: Number(y) } };
}

describe("a mão que cutuca (#152)", () => {
  it("cabe em 32 pixels, o limite do navegador perto da borda da janela", () => {
    const { svg, left, right } = picture(nudgeCursor(true, false));
    expect(svg).toContain('width="32" height="32"');
    expect(svg).toContain('viewBox="0 0 16 16"');
    expect(left).toBe(0);
    expect(right).toBeLessThan(16);
  });

  it("cutucando, a ponta do dedo toca o ponto do clique; parada, a mão recua um pouco", () => {
    const poke = picture(nudgeCursor(true, false));
    const rest = picture(nudgeCursor(false, false));
    expect(poke.hotspot).toEqual(rest.hotspot);
    expect(poke.cells.has(`${Math.floor(poke.hotspot.x / 2)},${Math.floor(poke.hotspot.y / 2)}`)).toBe(true);
    expect(rest.left - poke.left).toBe(2);
    expect(rest.right).toBeLessThan(16);
  });

  it("do outro lado, é a mesma mão espelhada", () => {
    for (const poking of [true, false]) {
      const hand = picture(nudgeCursor(poking, false));
      const mirrored = picture(nudgeCursor(poking, true));
      expect([...mirrored.cells].sort()).toEqual([...hand.cells].map((cell) => cell.split(",")).map(([x, y]) => `${15 - Number(x)},${y}`).sort());
      expect(mirrored.hotspot).toEqual({ x: 31 - hand.hotspot.x, y: hand.hotspot.y });
    }
  });

  it("cutuca duas vezes assim que o mouse chega, descansa e repete; sem as animações, fica parada", () => {
    const starts = (from: number, to: number) => {
      let count = 0;
      for (let at = from; at < to; at++) if (isPoking(at, true) && !(at > from && isPoking(at - 1, true))) count++;
      return count;
    };
    expect(isPoking(0, true)).toBe(true);
    expect(starts(0, 1_400)).toBe(2);
    expect(starts(1_400, 2_800)).toBe(2);
    expect(isPoking(800, true)).toBe(false);
    for (let at = 0; at < 1_400; at += 10) expect(isPoking(at, false)).toBe(false);
  });
});

describe("o nome ao lado da mão (#152)", () => {
  const view = { x: 0, y: 0, width: 500, height: 300 };
  const label = { width: 60, height: 10 };

  it("fica colado à direita dela, na altura da mão, e anda junto com o mouse", () => {
    const first = besideHand({ x: 100, y: 100 }, label, view, 1);
    expect(first.flipped).toBe(false);
    // A mão parada vai até 30 pixels depois do clique.
    expect(first.x - label.width / 2 - 100).toBeGreaterThanOrEqual(30);
    expect(first.x - label.width / 2 - 100).toBeLessThanOrEqual(32);
    expect(first.y - label.height).toBeGreaterThan(100 - 7);
    expect(first.y).toBeLessThan(100 + 17);
    expect(besideHand({ x: 130, y: 90 }, label, view, 1)).toEqual({ x: first.x + 30, y: first.y - 10, flipped: false });
  });

  it("de perto (zoom), a distância até a mão encolhe junto: o cursor não muda de tamanho", () => {
    const near = besideHand({ x: 100, y: 100 }, label, view, 0.25);
    const far = besideHand({ x: 100, y: 100 }, label, view, 1);
    expect(near.x - label.width / 2 - 100).toBeCloseTo((far.x - label.width / 2 - 100) / 4);
  });

  it("sem espaço à direita, a mão e o nome trocam de lado; sem espaço em nenhum, o nome não sai da tela", () => {
    const right = besideHand({ x: 450, y: 100 }, label, view, 1);
    expect(right.flipped).toBe(true);
    expect(right.x + label.width / 2).toBeLessThanOrEqual(450 - 30);
    const narrow = besideHand({ x: 40, y: 100 }, label, { ...view, width: 80 }, 1);
    expect(narrow).toMatchObject({ flipped: false, x: 50 });
  });

  it("junto do alto ou de baixo da tela, o nome continua inteiro", () => {
    expect(besideHand({ x: 100, y: 0 }, label, view, 1).y).toBeGreaterThanOrEqual(label.height);
    expect(besideHand({ x: 100, y: 299 }, label, view, 1).y).toBeLessThanOrEqual(300);
  });
});
