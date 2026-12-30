import { WHEEL_MAX_LINES } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { cellAt, WheelLines } from "../src/terminal/mouse";

const PIXELS = 0;
const LINES = 1;
const PAGES = 2;

describe("WheelLines (#170)", () => {
  it("um toque da roda dá 3 linhas, em pixels ou em linhas", () => {
    const wheel = new WheelLines();
    expect(wheel.add({ deltaY: 100, deltaMode: PIXELS })).toBe(3);
    expect(wheel.add({ deltaY: -100, deltaMode: PIXELS })).toBe(-3);
    expect(wheel.add({ deltaY: 3, deltaMode: LINES })).toBe(3);
  });

  it("dez pedacinhos (touchpad) dão as mesmas 3 linhas no total", () => {
    const wheel = new WheelLines();
    const lines = Array.from({ length: 10 }, () => wheel.add({ deltaY: 10, deltaMode: PIXELS }));
    expect(lines.reduce((sum, count) => sum + count, 0)).toBe(3);
    expect(lines[0]).toBe(0);
  });

  it("ao virar o sentido, o resto do outro lado não conta", () => {
    const wheel = new WheelLines();
    expect(wheel.add({ deltaY: 30, deltaMode: PIXELS })).toBe(0);
    expect(wheel.add({ deltaY: -34, deltaMode: PIXELS })).toBe(-1);
  });

  it("nunca passa do limite de uma mensagem, e o que passou não fica para depois", () => {
    const wheel = new WheelLines();
    expect(wheel.add({ deltaY: 50_000, deltaMode: PIXELS })).toBe(WHEEL_MAX_LINES);
    expect(wheel.add({ deltaY: 1, deltaMode: PIXELS })).toBe(0);
    expect(wheel.add({ deltaY: -9, deltaMode: PAGES })).toBe(-WHEEL_MAX_LINES);
  });

  it("rolar para o lado não é rolar", () => {
    expect(Object.is(new WheelLines().add({ deltaY: 0, deltaMode: PIXELS }), 0)).toBe(true);
  });
});

describe("cellAt (#170)", () => {
  const rect = { left: 100, top: 50, width: 800, height: 480 };

  it("acha a célula, com a grade em tamanho normal e encolhida", () => {
    expect(cellAt({ clientX: 100, clientY: 50 }, rect, 80, 24)).toEqual({ col: 0, row: 0 });
    expect(cellAt({ clientX: 125, clientY: 95 }, rect, 80, 24)).toEqual({ col: 2, row: 2 });
    expect(cellAt({ clientX: 125, clientY: 95 }, { ...rect, width: 400, height: 240 }, 80, 24)).toEqual({ col: 5, row: 4 });
  });

  it("fora da grade, dá a célula da borda", () => {
    expect(cellAt({ clientX: 0, clientY: 0 }, rect, 80, 24)).toEqual({ col: 0, row: 0 });
    expect(cellAt({ clientX: 900, clientY: 530 }, rect, 80, 24)).toEqual({ col: 79, row: 23 });
  });

  it("sem tamanho ainda (painel abrindo), dá a primeira", () => {
    expect(cellAt({ clientX: 10, clientY: 10 }, { left: 0, top: 0, width: 0, height: 0 }, 80, 24)).toEqual({ col: 0, row: 0 });
  });
});
