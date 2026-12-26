import { inDeskArea, type Point } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { slide } from "../src/game/collide";
import { feetBlocked } from "../src/game/props";
import { walkTick, type AutoWalk } from "../src/game/route";
import { WALK_SPEED } from "../src/game/track";
import { WalkGrid, deskTarget, findPath } from "../src/game/walk-grid";
import { MAPS, type MapUnderTest } from "./fixtures/maps";

const FRAME_MS = 1000 / 60;
const gridOf = ({ map, walls, jambs, furniture }: MapUnderTest) => new WalkGrid(map.widthPx, map.heightPx, [...walls, ...jambs, ...furniture.map(({ rect }) => rect)]);

/** Anda como o jogo, quadro a quadro, até a caminhada acabar ou desistir. Devolve onde parou. */
function walkTo(start: Point, route: Point[], solids: MapUnderTest["solids"]): Point {
  let at = start;
  let walk: AutoWalk | null = { route, progress: null };
  for (let time = 0; walk; time += FRAME_MS) {
    const step = walkTick(walk, false, at, time, WALK_SPEED);
    walk = step.walk;
    if (walk) at = slide(at, { x: (step.velocity.x * FRAME_MS) / 1000, y: (step.velocity.y * FRAME_MS) / 1000 }, solids);
  }
  return at;
}

describe.each(MAPS.map((office) => [office.file, office] as const))("andar sozinho em %s (#126)", (_file, office) => {
  const { map, solids } = office;
  const grid = gridOf(office);
  const meeting = map.rooms[0]!.zone;
  const targets = [...map.desks.map((desk) => ({ name: desk.id, at: deskTarget(grid, desk, map.seats) })), { name: "sala de reunião", at: grid.nearestFree({ x: meeting.x + 60, y: meeting.y + 236 }) }];

  it("da entrada, de cada assento e de cada mesa, chega a toda mesa e à sala de reunião", () => {
    expect(targets.filter(({ at }) => at === null)).toEqual([]);
    const stuck: string[] = [];
    for (const from of [map.spawn, ...map.seats, ...targets.map(({ at }) => at!)]) {
      // Ninguém para bem no meio de uma casa da grade.
      const start = slide(from, { x: 1.3, y: -0.9 }, solids);
      for (const { name, at } of targets) {
        const path = findPath(grid, start, at!);
        const end = path && walkTo(start, path, solids);
        if (!end || Math.hypot(end.x - at!.x, end.y - at!.y) > 4) stuck.push(`de ${from.x},${from.y} para ${name}: ${end ? `parou em ${end.x.toFixed(1)},${end.y.toFixed(1)}` : "sem caminho"}`);
      }
    }
    expect(stuck).toEqual([]);
  });

  it("com todas as mesas fechadas, quem já estava em qualquer lugar ainda consegue sair dali andando", () => {
    const STEP = 2;
    const cols = map.widthPx / STEP;
    const at = (id: number): Point => ({ x: (id % cols) * STEP, y: Math.floor(id / cols) * STEP });
    const total = (cols * map.heightPx) / STEP;
    const standing = Array.from({ length: total }, (_, id) => !feetBlocked(at(id), solids));
    const reach = (free: (id: number) => boolean) => {
      const start = (map.spawn.y / STEP) * cols + map.spawn.x / STEP;
      const seen = new Set([start]);
      const queue = [start];
      while (queue.length > 0) {
        const id = queue.pop()!;
        for (const next of [id - 1, id + 1, id - cols, id + cols]) {
          if (next < 0 || next >= total || seen.has(next) || !free(next)) continue;
          seen.add(next);
          queue.push(next);
        }
      }
      return seen;
    };
    const outside = (id: number) => standing[id]! && !map.desks.some((desk) => inDeskArea(desk.zone, at(id)));
    const closed = reach(outside);
    const trapped = [...reach((id) => standing[id]!)].filter((id) => outside(id) && !closed.has(id));
    expect(trapped.map(at)).toEqual([]);
  });
});
