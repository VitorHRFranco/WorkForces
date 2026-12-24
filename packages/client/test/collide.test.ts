import { parseOfficeMap, type Point, type Rect } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import officeTmj from "../../../assets/map/office.tmj?raw";
import { mapBorders, slide } from "../src/game/collide";
import { feetBox } from "../src/game/people";
import { solidRect } from "../src/game/props";
import { WALK_SPEED } from "../src/game/track";

const raw = JSON.parse(officeTmj) as { layers: { name: string; width: number; data: number[] }[] };
const map = parseOfficeMap(raw);
const size = map.tileSize;
const tiles = raw.layers.find((layer) => layer.name === "walls")!;
const walls: Rect[] = tiles.data.flatMap((tile, i) => (tile === 0 ? [] : [{ x: (i % tiles.width) * size, y: Math.floor(i / tiles.width) * size, width: size, height: size }]));
const solids = [...walls, ...map.props.flatMap((prop) => solidRect(prop) ?? []), ...mapBorders(map.widthPx, map.heightPx)];

/** Quanto os pés entram no bloqueio mais invadido, em px. */
function depth(at: Point): number {
  const box = feetBox(at);
  return Math.max(...solids.map((s) => Math.min(box.x + box.width - s.x, s.x + s.width - box.x, box.y + box.height - s.y, s.y + s.height - box.y)));
}
const STEP = WALK_SPEED / 60;
const DIAGONAL = STEP * Math.SQRT1_2;
function hold(at: Point, by: Point, frames: number): Point {
  for (let i = 0; i < frames; i++) {
    at = slide(at, by, solids);
    expect(depth(at), `em ${at.x},${at.y}`).toBeLessThanOrEqual(0.02);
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

  it("andando à toa para qualquer lado, a passos de qualquer tamanho, ninguém entra em parede nem móvel", () => {
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const starts = [map.spawn, { x: 648, y: 262 }, { x: 900, y: 262 }, { x: 992, y: 400 }];
    let worst = 0;
    for (const start of starts) {
      expect(depth(start), `partida ${start.x},${start.y}`).toBeLessThanOrEqual(0);
      let at: Point = start;
      for (let leg = 0; leg < 1500; leg++) {
        const step = STEP * (random() < 0.2 ? 12 * random() : 0.5 + random());
        const dx = Math.floor(random() * 3) - 1;
        const dy = Math.floor(random() * 3) - 1;
        const length = Math.hypot(dx, dy) || 1;
        for (let i = Math.floor(random() * 25); i >= 0; i--) {
          at = slide(at, { x: (dx / length) * step, y: (dy / length) * step }, solids);
          worst = Math.max(worst, depth(at));
        }
      }
    }
    expect(worst).toBeLessThanOrEqual(0.02);
  });
});
