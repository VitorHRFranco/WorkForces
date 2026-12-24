import { inDeskArea, inZone, parseOfficeMap, type DeskSpot, type Point, type Rect, type Seat } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import officeTmj from "../../../assets/map/office.tmj?raw";
import { doorJambs } from "../src/game/doors";
import { solidRect } from "../src/game/props";
import { ARRIVE_PX } from "../src/game/route";
import { SIT_RADIUS } from "../src/game/seating";
import { WALK_CELL, WalkGrid, deskTarget, findPath, personTarget } from "../src/game/walk-grid";

/** Retângulos de colisão do mapa real (móveis sólidos + tiles das camadas com `collides`). */
function officeBlocks(): { widthPx: number; heightPx: number; blocks: Rect[]; map: ReturnType<typeof parseOfficeMap> } {
  const raw = JSON.parse(officeTmj) as {
    tilewidth: number;
    layers: {
      type: string;
      width?: number;
      data?: number[];
      properties?: { name: string; value: unknown }[];
    }[];
  };
  const map = parseOfficeMap(raw);
  const blocks: Rect[] = [...map.doors.flatMap(doorJambs), ...map.props.flatMap((prop) => solidRect(prop) ?? [])];
  const size = map.tileSize;
  for (const layer of raw.layers) {
    if (layer.type !== "tilelayer" || !layer.data || !layer.width) continue;
    if (!layer.properties?.some((property) => property.name === "collides" && property.value === true)) continue;
    for (let i = 0; i < layer.data.length; i++) {
      if (layer.data[i] === 0) continue;
      const col = i % layer.width;
      const row = Math.floor(i / layer.width);
      blocks.push({ x: col * size, y: row * size, width: size, height: size });
    }
  }
  return { widthPx: map.widthPx, heightPx: map.heightPx, blocks, map };
}

function sameCell(grid: WalkGrid, a: Point, b: Point): boolean {
  const ca = grid.cellOf(a);
  const cb = grid.cellOf(b);
  return ca.cx === cb.cx && ca.cy === cb.cy;
}

describe("grade de passagem e caminho", () => {
  it("usa células de 8 px e converte ponto ↔ célula ↔ centro", () => {
    expect(WALK_CELL).toBe(8);
    const grid = new WalkGrid(96, 48, []);
    expect(grid.cellOf({ x: 8, y: 8 })).toEqual({ cx: 1, cy: 1 });
    expect(grid.center({ cx: 1, cy: 1 })).toEqual({ x: 12, y: 12 });
    // Células na borda externa do mapa bloqueiam pelos pés (16×8) saírem de [0, widthPx]×[0, heightPx].
    expect(grid.free({ cx: 0, cy: 1 })).toBe(false);
    expect(grid.free({ cx: 1, cy: 0 })).toBe(false);
    expect(grid.free({ cx: 11, cy: 1 })).toBe(false);
    expect(grid.free({ cx: 1, cy: 1 })).toBe(true);
    expect(grid.free({ cx: -1, cy: 1 })).toBe(false);
  });

  it("contorna uma parede com passagem por baixo e simplifica trechos retos", () => {
    const wall: Rect = { x: 32, y: 0, width: 16, height: 32 };
    const grid = new WalkGrid(96, 48, [wall]);
    const path = findPath(grid, { x: 8, y: 8 }, { x: 72, y: 8 });
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(0);
    for (const point of path!) {
      expect(grid.free(grid.cellOf(point))).toBe(true);
    }
    expect(path!.some((point) => point.y >= 32)).toBe(true);
    expect(path![0]).not.toEqual(grid.center(grid.cellOf({ x: 8, y: 8 })));
    expect(path![path!.length - 1]).toEqual(grid.center(grid.cellOf({ x: 72, y: 8 })));

    // Simplificação: pontos consecutivos (partindo da célula inicial) sempre mudam de direção.
    const full = [grid.center(grid.cellOf({ x: 8, y: 8 })), ...path!];
    for (let i = 1; i + 1 < full.length; i++) {
      const dx1 = Math.sign(full[i]!.x - full[i - 1]!.x);
      const dy1 = Math.sign(full[i]!.y - full[i - 1]!.y);
      const dx2 = Math.sign(full[i + 1]!.x - full[i]!.x);
      const dy2 = Math.sign(full[i + 1]!.y - full[i]!.y);
      expect([dx1, dy1]).not.toEqual([dx2, dy2]);
    }
  });

  it("devolve null quando a grade está fechada no meio", () => {
    const wall: Rect = { x: 32, y: 0, width: 16, height: 48 };
    const grid = new WalkGrid(96, 48, [wall]);
    expect(findPath(grid, { x: 8, y: 8 }, { x: 72, y: 8 })).toBeNull();
  });

  it("devolve lista vazia quando já está no destino e null quando o destino está bloqueado", () => {
    const wall: Rect = { x: 32, y: 0, width: 16, height: 32 };
    const grid = new WalkGrid(96, 48, [wall]);
    expect(findPath(grid, { x: 12, y: 12 }, { x: 12, y: 12 })).toEqual([]);
    expect(findPath(grid, { x: 9, y: 9 }, { x: 15, y: 15 })).toEqual([]);
    expect(findPath(grid, { x: 12, y: 12 }, { x: 40, y: 12 })).toBeNull();
  });

  it("diagonal não corta quina quando as duas ortogonais estão bloqueadas", () => {
    // Bloqueia (5,4) e (4,5) e todo o entorno para separar os dois lados só por essa quina.
    const topRight: Rect = { x: 44, y: 0, width: 40, height: 36 };
    const bottomLeft: Rect = { x: 0, y: 36, width: 36, height: 40 };
    const grid = new WalkGrid(80, 80, [topRight, bottomLeft]);
    expect(grid.free({ cx: 4, cy: 4 })).toBe(true);
    expect(grid.free({ cx: 5, cy: 5 })).toBe(true);
    expect(grid.free({ cx: 5, cy: 4 })).toBe(false);
    expect(grid.free({ cx: 4, cy: 5 })).toBe(false);

    expect(findPath(grid, grid.center({ cx: 4, cy: 4 }), grid.center({ cx: 5, cy: 5 }))).toBeNull();
  });

  it("nearestFree devolve a célula livre mais perto quando o ponto cai num bloqueio", () => {
    const block: Rect = { x: 24, y: 24, width: 16, height: 16 };
    const grid = new WalkGrid(80, 80, [block]);
    const inside: Point = { x: 30, y: 30 };
    expect(grid.free(grid.cellOf(inside))).toBe(false);

    const found = grid.nearestFree(inside);
    expect(found).not.toBeNull();
    expect(grid.free(grid.cellOf(found!))).toBe(true);

    // Nenhuma outra célula livre da grade pode estar mais perto de `inside`.
    const foundDist = Math.hypot(found!.x - inside.x, found!.y - inside.y);
    for (let cy = 0; cy < 10; cy++) {
      for (let cx = 0; cx < 10; cx++) {
        if (!grid.free({ cx, cy })) continue;
        const c = grid.center({ cx, cy });
        expect(Math.hypot(c.x - inside.x, c.y - inside.y)).toBeGreaterThanOrEqual(foundDist - 1e-9);
      }
    }
  });

  it("nearestFree pula pontos da lista avoid", () => {
    const grid = new WalkGrid(80, 80, []);
    const at: Point = { x: 36, y: 36 };
    const found = grid.nearestFree(at, [at]);
    expect(found).not.toBeNull();
    expect(sameCell(grid, found!, at)).toBe(false);
    expect(Math.hypot(found!.x - at.x, found!.y - at.y)).toBe(WALK_CELL);
  });

  it("findPath começando colado num móvel (célula bloqueada) parte da célula livre mais perto", () => {
    // Móvel em y=20..36; ponto (36, 37) encosta na base do móvel, mas o centro da célula (4,4) é (36,36) e colide.
    const furniture: Rect = { x: 20, y: 20, width: 32, height: 16 };
    const grid = new WalkGrid(96, 80, [furniture]);
    const start: Point = { x: 36, y: 37 };
    expect(grid.free(grid.cellOf(start))).toBe(false);

    const goal: Point = { x: 76, y: 60 };
    const path = findPath(grid, start, goal);
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(0);
    for (const point of path!) {
      expect(grid.free(grid.cellOf(point))).toBe(true);
    }
    expect(path![path!.length - 1]).toEqual(grid.center(grid.cellOf(goal)));
  });

  it("deskTarget fica dentro da zona e nunca devolve o ponto (nem a célula) de um assento", () => {
    const grid = new WalkGrid(80, 80, []);
    const desk: DeskSpot = { id: "mesa-1", zone: { x: 12, y: 12, width: 48, height: 48 }, slots: [] };
    // Centro da zona é (36, 36), que é o centro exato da célula (4, 4). Larga o bastante para sobrar lugar fora do raio de sentar.
    const centerSeat: Seat = { x: 36, y: 36, dir: "up" };
    const target = deskTarget(grid, desk, [centerSeat]);
    expect(target).not.toBeNull();
    expect(inZone(desk.zone, target!)).toBe(true);
    expect(grid.free(grid.cellOf(target!))).toBe(true);
    expect(target).not.toEqual({ x: centerSeat.x, y: centerSeat.y });
    expect(sameCell(grid, target!, centerSeat)).toBe(false);

    // Mesmo quando o assento não está alinhado ao centro da célula, a célula dele continua excluída.
    const offCenterSeat: Seat = { x: 33, y: 38, dir: "up" };
    const target2 = deskTarget(grid, desk, [offCenterSeat]);
    expect(target2).not.toBeNull();
    expect(inZone(desk.zone, target2!)).toBe(true);
    expect(sameCell(grid, target2!, offCenterSeat)).toBe(false);
  });

  it("deskTarget não para a até SIT_RADIUS de um assento: chegar ali faria sentar no lugar do dono (#67)", () => {
    const grid = new WalkGrid(80, 80, []);
    const desk: DeskSpot = { id: "mesa-1", zone: { x: 24, y: 24, width: 24, height: 24 }, slots: [] };
    // Assento a 8 px do centro da zona: a célula do centro (36, 36) está fora da célula do assento, mas dentro do raio de sentar.
    const seat: Seat = { x: 44, y: 36, dir: "up" };
    const target = deskTarget(grid, desk, [seat]);
    expect(target).not.toBeNull();
    expect(Math.hypot(target!.x - seat.x, target!.y - seat.y)).toBeGreaterThan(SIT_RADIUS);

    // A caminhada para a até ARRIVE_PX antes do alvo: um alvo a 16 px do assento ainda deixaria sentar nele.
    const near: Seat = { x: 52, y: 36, dir: "up" };
    const target2 = deskTarget(grid, desk, [near]);
    expect(Math.hypot(target2!.x - near.x, target2!.y - near.y)).toBeGreaterThan(SIT_RADIUS + ARRIVE_PX);
  });

  it("deskTarget devolve null quando não há célula livre fora dos assentos na zona", () => {
    const desk: DeskSpot = { id: "mesa-fechada", zone: { x: 24, y: 24, width: 16, height: 16 }, slots: [] };
    const grid = new WalkGrid(80, 80, [{ x: 16, y: 16, width: 32, height: 32 }]);
    expect(deskTarget(grid, desk, [])).toBeNull();
  });

  it("personTarget busca a célula livre mais perto de 16 px abaixo da pessoa", () => {
    const grid = new WalkGrid(80, 80, []);
    expect(personTarget(grid, { x: 36, y: 28 })).toEqual({ x: 36, y: 44 });

    // Com um móvel logo abaixo da pessoa, desvia para a célula livre mais perto de (36, 44).
    const gridBlocked = new WalkGrid(80, 80, [{ x: 24, y: 36, width: 24, height: 16 }]);
    const target = personTarget(gridBlocked, { x: 36, y: 28 });
    expect(target).not.toBeNull();
    expect(gridBlocked.free(gridBlocked.cellOf(target!))).toBe(true);
  });

  it("no mapa real do escritório, chega da entrada até todas as mesas sem sentar nos assentos", () => {
    const { widthPx, heightPx, blocks, map } = officeBlocks();
    const grid = new WalkGrid(widthPx, heightPx, blocks);

    for (const desk of map.desks) {
      const target = deskTarget(grid, desk, map.seats);
      expect(target, `destino da ${desk.id}`).not.toBeNull();
      expect(inZone(desk.zone, target!), `${desk.id} dentro da zona`).toBe(true);
      expect(grid.free(grid.cellOf(target!)), `${desk.id} célula livre`).toBe(true);
      for (const seat of map.seats) {
        expect(sameCell(grid, target!, seat), `${desk.id} fora do assento`).toBe(false);
        expect(Math.hypot(target!.x - seat.x, target!.y - seat.y), `${desk.id} longe o bastante para não sentar`).toBeGreaterThan(SIT_RADIUS + ARRIVE_PX);
      }

      const path = findPath(grid, map.spawn, target!);
      expect(path, `caminho até ${desk.id}`).not.toBeNull();
      for (const point of path!) {
        expect(grid.free(grid.cellOf(point))).toBe(true);
      }
      if (path!.length > 0) {
        expect(path![path!.length - 1]).toEqual(target);
      }
    }
  });
});

describe("mesas fechadas na grade (#109)", () => {
  const { widthPx, heightPx, blocks, map } = officeBlocks();
  const zones = map.desks.map((desk) => desk.zone);

  it("o caminho contorna a zona, a mesa deixa de ter alvo dentro, e [] desfaz", () => {
    const grid = new WalkGrid(widthPx, heightPx, blocks);
    const desk = map.desks[1]!;
    const from = { x: 60, y: 220 };
    const to = { x: 330, y: 220 };
    grid.setBlocked([desk.zone]);
    const path = findPath(grid, from, to)!;
    expect(path.length).toBeGreaterThan(0);
    expect(path.some((point) => inDeskArea(desk.zone, point))).toBe(false);
    expect(deskTarget(grid, desk, map.seats)).toBeNull();
    const near = personTarget(grid, { x: 192, y: 198 })!;
    expect(inDeskArea(desk.zone, near)).toBe(false);
    grid.setBlocked([]);
    expect(deskTarget(grid, desk, map.seats)).not.toBeNull();
  });

  it("com as 8 mesas fechadas, ninguém fica preso: toda célula livre se alcança da entrada", () => {
    const grid = new WalkGrid(widthPx, heightPx, blocks);
    grid.setBlocked(zones);
    const start = grid.cellOf(map.spawn);
    const seen = new Set([start.cy * grid.cols + start.cx]);
    const queue = [start];
    while (queue.length > 0) {
      const { cx, cy } = queue.pop()!;
      for (const next of [{ cx: cx + 1, cy }, { cx: cx - 1, cy }, { cx, cy: cy + 1 }, { cx, cy: cy - 1 }]) {
        const id = next.cy * grid.cols + next.cx;
        if (!grid.free(next) || seen.has(id)) continue;
        seen.add(id);
        queue.push(next);
      }
    }
    let free = 0;
    for (let cy = 0; cy < grid.rows; cy++) for (let cx = 0; cx < grid.cols; cx++) if (grid.free({ cx, cy })) free++;
    expect(free).toBeGreaterThan(2500);
    expect(seen.size).toBe(free);
  });
});
