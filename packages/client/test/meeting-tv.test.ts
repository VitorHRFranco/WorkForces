import { WalkGrid, pieceImage, propDef, roomAt } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { TV_HOLD_MS, TV_PICTURES, meetingTvs, tvAt, tvFrame, tvPicture, tvSpots } from "../src/game/meeting-tv";
import { MAPS, OFFICE } from "./fixtures/maps";

const { map } = OFFICE;
const [tv] = meetingTvs(map);

describe("a TV da sala de reunião (#150)", () => {
  it("é a da parede da sala, e fora de uma sala uma TV é só enfeite", () => {
    expect(meetingTvs(map)).toHaveLength(1);
    expect(tv!.room).toBe("reuniao");
    const outside = { ...tv!.prop, x: 300, y: 300 };
    expect(roomAt(map, outside)).toBeNull();
    expect(meetingTvs({ ...map, props: [outside] })).toEqual([]);
  });

  it("com duas TVs numa sala, vale a primeira", () => {
    const second = { ...tv!.prop, x: tv!.prop.x + 90 };
    expect(meetingTvs({ ...map, props: [...map.props, second] })).toEqual([tv]);
  });

  it("o clique vale em cima do desenho dela", () => {
    const { x, y, width, height } = pieceImage(tv!.prop);
    expect(tvAt([tv!], { x: x + 1, y: y + 1 })).toBe(tv);
    expect(tvAt([tv!], { x: x + width - 1, y: y + height - 1 })).toBe(tv);
    expect(tvAt([tv!], { x: x - 1, y: y + 1 })).toBeNull();
    expect(tvAt([tv!], { x: x + 1, y: y + height + 1 })).toBeNull();
    expect(tvAt([tv!], null)).toBeNull();
  });

  it.each(MAPS.map((one) => [one.file, one] as const))("%s: cada sala tem a TV e o quadro, e quem vem de longe para ao lado dela, sem a tapar", (_, { map: plan, solids }) => {
    const tvs = meetingTvs(plan);
    expect(tvs.map(({ room }) => room).sort()).toEqual(plan.rooms.map(({ id }) => id).sort());
    expect(plan.boards.map(({ room }) => room).sort()).toEqual(plan.rooms.map(({ id }) => id).sort());
    const grid = new WalkGrid(plan.widthPx, plan.heightPx, solids);
    for (const one of tvs) {
      const at = grid.nearestFree(tvSpots(one)[0]!)!;
      expect(roomAt(plan, at)).toBe(one.room);
      const beside = Math.abs(at.x - one.prop.x) - pieceImage(one.prop).width / 2;
      expect(beside).toBeGreaterThan(8);
      expect(beside).toBeLessThan(32);
      expect(at.y - one.prop.y).toBeGreaterThan(0);
      expect(at.y - one.prop.y).toBeLessThan(72);
    }
  });
});

describe("o que a TV mostra durante a reunião (#150)", () => {
  const shown = (hostId: number, turns: number) => Array.from({ length: turns }, (_, i) => tvPicture(i * TV_HOLD_MS, hostId));

  it("troca a cada vez, sem repetir até passar por todas", () => {
    for (const hostId of [1, 2, 5, 6, 7, 12, 40]) expect(new Set(shown(hostId, TV_PICTURES)).size, `anfitrião ${hostId}`).toBe(TV_PICTURES);
  });

  it("fica na mesma imagem entre uma troca e outra", () => {
    expect(tvPicture(TV_HOLD_MS * 3 + 1, 4)).toBe(tvPicture(TV_HOLD_MS * 4 - 1, 4));
  });

  it("a ordem muda de uma reunião para outra", () => {
    expect(new Set([1, 2, 3, 4, 5, 6].map((hostId) => shown(hostId, TV_PICTURES).join())).size).toBe(6);
  });

  it("sem reunião ela apaga, e sem as animações fica na primeira imagem até a reunião acabar", () => {
    expect(tvFrame("tv", null, true, 0)).toBe("tv");
    expect(tvFrame("tv-3", null, false, 0)).toBe("tv");
    const first = tvFrame("tv", 4, false, 0);
    expect(first).toBe(tvPicture(0, 4));
    expect(tvFrame(first, 4, false, TV_HOLD_MS)).toBe(first);
    expect(tvFrame(first, 4, true, TV_HOLD_MS)).toBe(tvPicture(TV_HOLD_MS, 4));
    expect(tvPicture(TV_HOLD_MS, 4)).not.toBe(first);
  });

  it("cada imagem está no atlas, do tamanho da TV apagada, e não entra na bandeja de Decorar", () => {
    const off = propDef("tv")!;
    for (const name of new Set(shown(1, TV_PICTURES))) {
      const { w, h, place, solid } = propDef(name)!;
      expect({ w, h, place, solid }, name).toEqual({ w: off.w, h: off.h, place: "wall", solid: null });
    }
  });
});
