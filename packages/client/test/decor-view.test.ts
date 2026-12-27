import { SIT_RADIUS, feetBlocked, inZone, pieceImage, withDecor, type DecorPiece, type Point } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { ARROW_BOB, Floor, arrowBob, arrowTip, onArrow, pieceDepth, resettle, seatDepth } from "../src/game/decor-view";
import { OFFICE } from "./fixtures/maps";

const { map } = OFFICE;
/** O meio do corredor do mapa de sempre: chão livre à volta. */
const SPOT = { x: 440, y: 288 };
const floorWith = (...pieces: DecorPiece[]) => new Floor(withDecor(map, pieces));
const anywhere = () => false;
const standing = (at: Point) => ({ at, seat: null, standAt: null });

describe("quem está onde os móveis mudam (#127)", () => {
  it("um sofá em cima da pessoa a leva para o chão livre mais perto; longe dele, ninguém sai do lugar", () => {
    const floor = floorWith({ sprite: "sofa-blue", ...SPOT });
    const { at, seat } = resettle(floor, standing({ x: SPOT.x, y: SPOT.y - 4 }), anywhere);
    expect(seat).toBeNull();
    expect(feetBlocked(at, floor.solids)).toBe(false);
    expect(Math.hypot(at.x - SPOT.x, at.y - SPOT.y)).toBeLessThan(32);
    const far = standing({ x: SPOT.x + 90, y: SPOT.y + 20 });
    expect(resettle(floor, far, anywhere)).toEqual(far);
  });

  it("encostada num móvel, a pessoa continua onde está", () => {
    const floor = floorWith({ sprite: "sofa-blue", ...SPOT });
    const [solid] = floor.solids.filter((rect) => inZone(rect, { x: SPOT.x, y: SPOT.y - 4 }));
    const touching = standing({ x: SPOT.x, y: solid!.y + solid!.height + 8 });
    expect(resettle(floor, touching, anywhere)).toEqual(touching);
  });

  it("o sofá sai com alguém sentado: a pessoa fica em pé ali mesmo", () => {
    const sofa: DecorPiece = { sprite: "sofa-blue", ...SPOT };
    const [seat] = floorWith(sofa).map.seats.filter((candidate) => Math.hypot(candidate.x - SPOT.x, candidate.y - SPOT.y) < 40);
    const before = { at: { x: seat!.x, y: seat!.y }, seat: seat!, standAt: { x: seat!.x, y: SPOT.y + 12 } };
    const after = resettle(floorWith(), before, anywhere);
    expect(after).toEqual({ at: before.at, seat: null, standAt: null });
  });

  it("o sofá muda de cor com alguém sentado: a pessoa continua sentada", () => {
    const seat = floorWith({ sprite: "sofa-blue", ...SPOT }).map.seats.find((candidate) => Math.hypot(candidate.x - SPOT.x, candidate.y - SPOT.y) < 40)!;
    const before = { at: { x: seat.x, y: seat.y }, seat, standAt: { x: seat.x, y: SPOT.y + 12 } };
    expect(resettle(floorWith({ sprite: "sofa-navy", ...SPOT }), before, anywhere)).toEqual(before);
  });

  it("sentada, com um móvel novo onde ela estava antes de sentar: ao levantar, vai para um lugar livre", () => {
    const sofa: DecorPiece = { sprite: "sofa-blue", ...SPOT };
    const seat = floorWith(sofa).map.seats.find((candidate) => Math.hypot(candidate.x - SPOT.x, candidate.y - SPOT.y) < 40)!;
    const standAt = { x: SPOT.x, y: SPOT.y + 14 };
    const floor = floorWith(sofa, { sprite: "coffee-table", x: SPOT.x, y: SPOT.y + 20 });
    expect(feetBlocked(standAt, floor.solids)).toBe(true);
    const after = resettle(floor, { at: { x: seat.x, y: seat.y }, seat, standAt }, anywhere);
    expect(after.seat).toEqual(seat);
    expect(feetBlocked(after.standAt!, floor.solids)).toBe(false);
  });

  it("cercada por móveis, a pessoa sai para onde dá para andar até a entrada", () => {
    // Um cercado de divisórias em volta dela, sem saída.
    const box: DecorPiece[] = [
      { sprite: "cubicle-back", x: SPOT.x, y: SPOT.y - 36 },
      { sprite: "cubicle-back", x: SPOT.x, y: SPOT.y + 36 },
      { sprite: "cubicle-side", x: SPOT.x - 60, y: SPOT.y + 36 },
      { sprite: "cubicle-side", x: SPOT.x + 60, y: SPOT.y + 36 },
    ];
    const floor = floorWith(...box);
    expect(feetBlocked(SPOT, floor.solids)).toBe(false);
    const { at } = resettle(floor, standing(SPOT), anywhere);
    expect(at).not.toEqual(SPOT);
    expect(floor.open(at)).toBe(true);
  });

  it("não atravessa a parede, mesmo quando do outro lado é mais perto em linha reta", () => {
    // Encostada na parede da sala de reunião, do lado de fora, e cercada nos outros três lados.
    const at = { x: 788, y: 264 };
    const floor = floorWith({ sprite: "cubicle-back", x: 743, y: 234 }, { sprite: "cubicle-back", x: 743, y: 300 }, { sprite: "cubicle-side", x: 718, y: 300 });
    const after = resettle(floor, standing(at), anywhere).at;
    expect(floor.open(after)).toBe(true);
    expect(inZone(map.rooms[0]!.zone, after)).toBe(false);
  });

  it("não vai para dentro de uma mesa ou sala fechada: o servidor a mandaria de volta", () => {
    const sofa = floorWith({ sprite: "sofa-blue", ...SPOT });
    const first = resettle(sofa, standing(SPOT), anywhere).at;
    const second = resettle(sofa, standing(SPOT), (to) => Math.hypot(to.x - first.x, to.y - first.y) < 20).at;
    expect(Math.hypot(second.x - first.x, second.y - first.y)).toBeGreaterThanOrEqual(20);
  });
});

describe("a ordem do desenho", () => {
  it("o tapete fica embaixo de todos, e o resto pela base", () => {
    const rug = pieceDepth({ sprite: "rug-diamond-blue", x: 0, y: 600 });
    expect(rug).toBeLessThan(98);
    expect(pieceDepth({ sprite: "bin", x: 0, y: 50 })).toBe(150);
  });

  it("sentada de frente ou de lado, a pessoa aparece na frente da poltrona; de costas, o encosto a cobre", () => {
    const depthIn = (sprite: string) => {
      const piece = { sprite, ...SPOT };
      const { map: office } = floorWith(piece);
      const seat = office.seats.find((candidate) => Math.hypot(candidate.x - SPOT.x, candidate.y - SPOT.y) < SIT_RADIUS)!;
      return seatDepth(office, seat) - pieceDepth(piece);
    };
    for (const side of ["front", "left", "right"]) expect(depthIn(`armchair-blue-${side}`), side).toBeGreaterThan(0);
    expect(depthIn("armchair-blue-back")).toBeLessThan(0);
  });

  it("em pé na frente de um sofá de lado, a pessoa aparece na frente dele; atrás do braço, não", () => {
    for (const [side, front] of [["left", -1], ["right", 1]] as const) {
      const piece = { sprite: `sofa-blue-${side}`, ...SPOT };
      const floor = floorWith(piece);
      const over = (dx: number, dy: number) => floor.depthAt({ x: SPOT.x + front * dx, y: SPOT.y + dy }, null) - pieceDepth(piece);
      for (const [dx, dy] of [[22, -40], [22, -12], [28, -60]] as const) expect(over(dx, dy), `${side} ${dx},${dy}`).toBeGreaterThan(0);
      expect(over(12, -76), side).toBeLessThan(0);
      expect(over(60, -40), side).toBeLessThan(0);
      expect(over(20, 4), side).toBe(4);
    }
    const front = { sprite: "sofa-blue", ...SPOT };
    expect(floorWith(front).depthAt({ x: SPOT.x, y: SPOT.y - 24 }, null)).toBe(pieceDepth(front) - 24);
  });
});

describe("a seta em cima do aparelho de som, em Decorar (#125)", () => {
  const device = { sprite: "music-vinyl-wood", x: 648, y: 186 };
  const tip = arrowTip(device);

  it("aponta para o meio dele, sem o tapar", () => {
    expect(tip.x).toBe(device.x);
    expect(tip.y).toBeLessThan(pieceImage(device).y);
    expect(tip.y).toBeGreaterThan(pieceImage(device).y - 6);
  });

  it("sobe e desce de leve, sem encostar nele", () => {
    const lifts = Array.from({ length: 40 }, (_, i) => arrowBob(i * 50));
    expect(Math.min(...lifts)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...lifts)).toBeLessThanOrEqual(ARROW_BOB);
    expect(Math.max(...lifts) - Math.min(...lifts)).toBeGreaterThan(ARROW_BOB * 0.9);
  });

  it("o clique nela vale como o clique no aparelho, também de longe, quando ela cresce", () => {
    expect(onArrow(device, { x: tip.x, y: tip.y - 6 }, 1)).toBe(true);
    expect(onArrow(device, { x: tip.x, y: tip.y - 24 }, 1)).toBe(false);
    expect(onArrow(device, { x: tip.x, y: tip.y - 24 }, 2)).toBe(true);
    expect(onArrow(device, { x: tip.x + 12, y: tip.y - 6 }, 1)).toBe(false);
  });
});
