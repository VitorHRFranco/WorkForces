import { parseOfficeMap, type OfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import officeTmj from "../../../assets/map/office.tmj?raw";
import { deskPropOf, deskSprites } from "../src/game/desk-style-view";

const map = parseOfficeMap(JSON.parse(officeTmj));

describe("mesa com o estilo do dono (#63)", () => {
  it("acha o móvel desk-* dentro da zona de cada mesa do mapa padrão", () => {
    for (const desk of map.desks) expect(deskPropOf(map, desk.id)?.sprite.startsWith("desk-")).toBe(true);
    expect(deskPropOf(map, "mesa-99")).toBeNull();
  });

  it("mesa sem móvel desk-* na zona (mapa feito à mão): null, e nada quebra", () => {
    const bare: OfficeMap = { ...map, props: map.props.filter((prop) => !prop.sprite.startsWith("desk-")) };
    expect(deskPropOf(bare, "mesa-1")).toBeNull();
  });

  it("sem estilo fica o sprite do mapa; com estilo, a mesa e o enfeite escolhidos", () => {
    expect(deskSprites(null, "desk-wood")).toEqual({ desk: "desk-wood", deco: null });
    expect(deskSprites({ v: 1, desk: "gray", laptop: "light", plant: "flowers" }, "desk-wood")).toEqual({ desk: "desk-gray-light", deco: "deco-flowers" });
    expect(deskSprites({ v: 1, desk: "black", laptop: "dark", plant: "none" }, "desk-white")).toEqual({ desk: "desk-black-dark", deco: null });
  });
});
