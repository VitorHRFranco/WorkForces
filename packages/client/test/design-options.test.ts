import { existsSync, readFileSync } from "node:fs";
import { OFFICE_LOOKS, OFFICE_PLANS, PLAN_SIZE, TODAY_DESIGN, type OfficeDesign } from "@workforces/protocol";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { fewerDesks, floorChoices, nextChoice, previewArt, shownFloor } from "../src/pages/launcher/design-options";

const ROOMS: OfficeDesign = { plan: "rooms", look: "cozy", floor: null };

describe("a escolha da planta, do visual e do piso (#126)", () => {
  it("sem piso escolhido, vale o do visual, e ele acompanha a troca de visual; o escolhido fica", () => {
    expect(OFFICE_LOOKS.map((look) => shownFloor({ plan: "open", look, floor: null }))).toEqual(["carpet-gray", "concrete", "wood"]);
    expect(OFFICE_LOOKS.map((look) => shownFloor({ plan: "open", look, floor: "carpet-blue" }))).toEqual(["carpet-blue", "carpet-blue", "carpet-blue"]);
  });

  it("só nas Salas do Acolhedor há a opção de uma cor em cada sala, para poder voltar a ela", () => {
    expect(floorChoices(ROOMS)).toEqual([null, "carpet-gray", "carpet-blue", "concrete", "porcelain", "wood"]);
    expect(shownFloor(ROOMS)).toBeNull();
    for (const design of [{ ...ROOMS, look: "studio" }, TODAY_DESIGN] as OfficeDesign[]) expect(floorChoices(design)).not.toContain(null);
  });

  it("avisa quando a planta tem menos mesas que a de agora, e quem muda de lugar", () => {
    expect(fewerDesks({ ...ROOMS, plan: "compact" }, TODAY_DESIGN)).toEqual({ desks: 4, now: 8, from: 5 });
    expect(fewerDesks(TODAY_DESIGN, { ...ROOMS, plan: "open" })).toEqual({ desks: 8, now: 12, from: 9 });
    for (const [design, now] of [[ROOMS, TODAY_DESIGN], [{ ...TODAY_DESIGN, look: "studio" }, TODAY_DESIGN], [ROOMS, null]] as [OfficeDesign, OfficeDesign | null][]) expect(fewerDesks(design, now)).toBeNull();
  });

  it("as setas andam pelas opções e dão a volta; outra tecla não faz nada", () => {
    expect(["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].map((key) => nextChoice(key, 0, 4))).toEqual([1, 1, 3, 3]);
    expect(nextChoice("ArrowRight", 3, 4)).toBe(0);
    for (const key of ["Tab", " ", "Enter", "a"]) expect(nextChoice(key, 1, 4)).toBeNull();
  });

  it("toda combinação tem as imagens da prévia, do tamanho da planta", () => {
    const file = (url: string) => new URL(`../public${url}`, import.meta.url);
    for (const plan of OFFICE_PLANS) {
      for (const look of OFFICE_LOOKS) {
        for (const floor of floorChoices({ plan, look, floor: null })) {
          const { image, floor: under, tiled } = previewArt({ plan, look, floor });
          const { cols, rows } = PLAN_SIZE[plan];
          expect(existsSync(file(under)), under).toBe(true);
          const size = ({ width, height }: PNG) => ({ width, height });
          expect(size(PNG.sync.read(readFileSync(file(image))))).toEqual({ width: cols * 16, height: rows * 16 });
          expect(size(PNG.sync.read(readFileSync(file(under))))).toEqual(tiled ? { width: 32, height: 96 } : { width: cols * 16, height: rows * 16 });
        }
      }
    }
    // O piso do próprio Acolhedor é um desenho só dele; um escolhido na lista se repete por baixo.
    expect(previewArt(TODAY_DESIGN)).toEqual({ image: "/plans/classic-cozy.png", floor: "/plans/classic-cozy-floor.png", tiled: false });
    expect(previewArt({ ...ROOMS, floor: "wood" })).toEqual({ image: "/plans/rooms-cozy.png", floor: "/plans/floor-wood.png", tiled: true });
    expect(previewArt({ ...ROOMS, look: "studio" })).toEqual({ image: "/plans/rooms-studio.png", floor: "/plans/floor-concrete.png", tiled: true });
  });
});
