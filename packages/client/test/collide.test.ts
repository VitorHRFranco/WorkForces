import { parseOfficeMap, type Point, type Rect } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import officeTmj from "../../../assets/map/office.tmj?raw";
import { mapBorders, slide } from "../src/game/collide";
import { doorJambs } from "../src/game/doors";
import { feetBox } from "../src/game/people";
import { solidRect } from "../src/game/props";
import { WALK_SPEED } from "../src/game/track";

const raw = JSON.parse(officeTmj) as { layers: { name: string; width: number; data: number[] }[] };
const map = parseOfficeMap(raw);
const size = map.tileSize;
const tiles = raw.layers.find((layer) => layer.name === "walls")!;
const walls: Rect[] = tiles.data.flatMap((tile, i) => (tile === 0 ? [] : [{ x: (i % tiles.width) * size, y: Math.floor(i / tiles.width) * size, width: size, height: size }]));
const jambs = map.doors.flatMap(doorJambs);
const solids = [...walls, ...jambs, ...map.props.flatMap((prop) => solidRect(prop) ?? []), ...mapBorders(map.widthPx, map.heightPx)];

/** A folga entre os pés e um bloqueio, no eixo em que é maior; negativa quando os pés estão dentro dele. */
function gap(at: Point, s: Rect): number {
  const box = feetBox(at);
  return Math.max(s.x - box.x - box.width, box.x - s.x - s.width, s.y - box.y - box.height, box.y - s.y - s.height);
}
const DIRECTIONS = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const)).filter(([dx, dy]) => dx !== 0 || dy !== 0);
const STEP = WALK_SPEED / 60;
const DIAGONAL = STEP * Math.SQRT1_2;
function hold(at: Point, by: Point, frames: number): Point {
  for (let i = 0; i < frames; i++) {
    at = slide(at, by, solids);
    expect(Math.min(...solids.map((solid) => gap(at, solid))), `em ${at.x},${at.y}`).toBeGreaterThanOrEqual(-0.02);
  }
  return at;
}

describe("slide", () => {
  const box: Rect = { x: 100, y: 100, width: 20, height: 20 };
  it("para encostado, sem pular o bloqueio num quadro longo, e na diagonal desliza", () => {
    expect(slide({ x: 80, y: 115 }, { x: 200, y: 0 }, [box])).toEqual({ x: 92, y: 115 });
    expect(slide({ x: 110, y: 90 }, { x: 0, y: 200 }, [box])).toEqual({ x: 110, y: 100 });
    expect(slide({ x: 92, y: 115 }, { x: 5, y: 5 }, [box])).toEqual({ x: 92, y: 120 });
    expect(slide({ x: 50, y: 50 }, { x: 3, y: -4 }, [box])).toEqual({ x: 53, y: 46 });
  });
  it("quem já está dentro de um bloqueio consegue sair", () => {
    expect(slide({ x: 110, y: 115 }, { x: -30, y: 0 }, [box])).toEqual({ x: 80, y: 115 });
  });
});

describe("no mapa do app", () => {
  it("o vaso no canto da sala não empurra ninguém para dentro da parede", () => {
    const corner = { x: 864, y: 288 };
    expect(hold(corner, { x: -DIAGONAL, y: -DIAGONAL }, 60).y).toBeLessThan(288);
    // Encostado na parede de baixo, o vaso barra o caminho para a esquerda.
    expect(hold(corner, { x: -STEP, y: 0 }, 60)).toEqual(corner);
    expect(hold(corner, { x: -DIAGONAL, y: DIAGONAL }, 60)).toEqual(corner);
  });

  it("no vão da porta, os pés param antes de o corpo passar por cima da parede ao lado", () => {
    for (const { zone } of map.doors) {
      const middle = { x: zone.x + zone.width / 2, y: 340 };
      // O corpo tem até 14 px de cada lado dos pés.
      expect(hold(middle, { x: -STEP, y: 0 }, 60).x - 14).toBeGreaterThanOrEqual(zone.x);
      expect(hold(middle, { x: STEP, y: 0 }, 60).x + 14).toBeLessThanOrEqual(zone.x + zone.width);
    }
  });

  it("de dentro das salas, a parede de baixo só deixa passar pelas portas", () => {
    for (let x = 584; x <= 1048; x += 4) {
      if (solids.some((solid) => gap({ x, y: 262 }, solid) < 0)) continue; // a parede entre as salas e os vasos
      const end = hold({ x, y: 262 }, { x: 0, y: STEP }, 90);
      if (map.doors.some(({ zone }) => x >= zone.x + 16 && x <= zone.x + zone.width - 16)) expect(end.y, `x ${x}`).toBeGreaterThan(384);
      else expect(end.y, `x ${x}`).toBeLessThanOrEqual(288);
    }
  });

  // Da entrada, segue cada ponto a que dá para chegar, nas oito direções: todos os cantos, vasos, móveis, mesas e portas.
  it.each([STEP, 8, 24])("o mapa inteiro, a passos de %d px: ninguém entra em parede nem móvel, e só se chega ao que é chão", (step) => {
    const CELL = 2;
    const cols = map.widthPx / CELL;
    const key = (at: Point) => Math.floor(at.y / CELL) * cols + Math.floor(at.x / CELL);
    const seen = new Set([key(map.spawn)]);
    const queue: Point[] = [map.spawn];
    const touched = new Set<number>();
    const wrong: string[] = [];
    while (queue.length > 0) {
      const from = queue.pop()!;
      const near = solids.map((_, i) => i).filter((i) => gap(from, solids[i]!) <= step);
      for (const [dx, dy] of DIRECTIONS) {
        const length = step / Math.hypot(dx, dy);
        const to = slide(from, { x: dx * length, y: dy * length }, near.map((i) => solids[i]!));
        const box = feetBox(to);
        for (const i of near) {
          const inside = -gap(to, solids[i]!);
          if (inside > 0.02) wrong.push(`de ${from.x},${from.y} para ${to.x},${to.y}`);
          if (Math.abs(inside) <= 0.02) touched.add(i);
        }
        expect(box.x >= -0.02 && box.y >= -0.02 && box.x + box.width <= map.widthPx + 0.02 && box.y + box.height <= map.heightPx + 0.02).toBe(true);
        if (seen.has(key(to))) continue;
        seen.add(key(to));
        queue.push(to);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    // Encostou em todos os móveis do mapa, e entrou nas duas salas.
    const furniture = map.props.flatMap((prop) => (solidRect(prop) ? [prop.sprite] : []));
    expect(furniture.filter((_, i) => !touched.has(walls.length + jambs.length + i))).toEqual([]);
    for (const room of [{ x: 648, y: 262 }, { x: 900, y: 262 }]) expect([...seen].some((id) => Math.hypot((id % cols) * CELL - room.x, Math.floor(id / cols) * CELL - room.y) < 24)).toBe(true);
  });
});
