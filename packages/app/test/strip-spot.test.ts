import { describe, expect, it } from "vitest";
import { stripSpot } from "../src/screen/strip-spot.js";

/** Um monitor de 1920×1080 à direita do principal, com 48 de barra de tarefas. */
const AREA = { x: 1920, y: 0, width: 1920, height: 1032 };
const SIZE = { width: 420, height: 60 };

describe("onde a faixa fica (#118)", () => {
  it("embaixo e no meio do monitor, logo acima da barra de tarefas", () => {
    expect(stripSpot(AREA, SIZE, null)).toEqual({ x: 2670, y: 962 });
  });

  it("com o app em outro monitor, ou longe do pé deste, não muda", () => {
    expect(stripSpot(AREA, SIZE, { x: 0, y: 0, width: 1920, height: 1032 })).toEqual({ x: 2670, y: 962 });
    expect(stripSpot(AREA, SIZE, { x: 2000, y: 40, width: 1000, height: 700 })).toEqual({ x: 2670, y: 962 });
  });

  it("não cobre a barrinha do app: maximizado neste monitor, sobe para cima dela", () => {
    expect(stripSpot(AREA, SIZE, AREA)).toEqual({ x: 2670, y: 888 });
  });
});
