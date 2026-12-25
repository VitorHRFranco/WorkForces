import { describe, expect, it } from "vitest";
import { glide, keyZoom, labelScale, wheelZoom, zoomKey, zoomText } from "../src/game/zoom";

const wheel = (deltaY: number, more: { deltaMode?: number; ctrlKey?: boolean } = {}) => ({ deltaY, deltaMode: 0, ctrlKey: false, ...more });

describe("zoom do escritório (#138)", () => {
  it("cada passo da roda muda uns 10%, e 15 passos vão de 1× a 4× sem passar", () => {
    expect(wheelZoom(1, wheel(-100))).toBeCloseTo(1.1);
    let zoom = 1;
    for (let i = 0; i < 15; i++) zoom = wheelZoom(zoom, wheel(-100));
    expect(zoom).toBe(4);
    expect(wheelZoom(4, wheel(-100))).toBe(4);
    expect(wheelZoom(1, wheel(100))).toBe(1);
  });

  it("anda na proporção do movimento: muitos passos pequenos valem um grande, e voltar o mesmo tanto dá o tamanho de antes", () => {
    let zoom = 2;
    for (let i = 0; i < 10; i++) zoom = wheelZoom(zoom, wheel(-10));
    expect(zoom).toBeCloseTo(wheelZoom(2, wheel(-100)));
    expect(wheelZoom(zoom, wheel(100))).toBeCloseTo(2);
  });

  it("uma roda que conta em linhas anda igual, e a pinça anda mais por pixel", () => {
    expect(wheelZoom(2, wheel(-3, { deltaMode: 1 }))).toBeCloseTo(wheelZoom(2, wheel(-100)));
    expect(wheelZoom(2, wheel(-5, { ctrlKey: true }))).toBeGreaterThan(wheelZoom(2, wheel(-5)));
    // Ctrl com a roda de verdade não é pinça: um passo é um passo.
    expect(wheelZoom(2, wheel(-100, { ctrlKey: true }))).toBeCloseTo(wheelZoom(2, wheel(-100)));
  });

  it("as teclas pulam para o próximo tamanho inteiro e param nas pontas", () => {
    expect([keyZoom(1.4, 1), keyZoom(1.4, -1)]).toEqual([2, 1]);
    expect([keyZoom(2, 1), keyZoom(2, -1)]).toEqual([3, 1]);
    expect([keyZoom(4, 1), keyZoom(1, -1)]).toEqual([4, 1]);
    // Quem lê "2×" na tela não aperta a tecla e continua em "2×".
    expect([keyZoom(2.04, -1), keyZoom(1.96, 1)]).toEqual([1, 3]);
  });

  it("o deslize chega ao alvo em até 200 ms, também com quadros lentos, e não passa dele", () => {
    for (const frame of [7, 16, 50, 400]) {
      let zoom = 1;
      let spent = 0;
      while (zoom !== 4) {
        const next = glide(zoom, 4, frame);
        expect(next).toBeGreaterThan(zoom);
        expect(next).toBeLessThanOrEqual(4);
        zoom = next;
        spent += frame;
      }
      expect(spent).toBeLessThanOrEqual(Math.max(frame, 200));
    }
    expect(glide(4, 1, 16)).toBeLessThan(4);
  });

  it("só +, − e 0 são do zoom: os números das reações, não", () => {
    expect(["+", "=", "-", "0"].map(zoomKey)).toEqual(["in", "in", "out", "reset"]);
    expect(["1", "2", "3", "4", "5", "a"].map(zoomKey)).toEqual(Array(6).fill(null));
  });

  it("de longe os nomes ficam do tamanho de hoje na tela; de perto crescem com o mapa", () => {
    expect([1, 1.5, 2, 4].map((zoom) => labelScale(zoom) * zoom)).toEqual([2, 2, 2, 4]);
  });

  it("o tamanho escrito tem uma casa, com a vírgula do idioma", () => {
    expect(zoomText(1.4, "pt-BR")).toBe("1,4×");
    expect(zoomText(1.4, "en")).toBe("1.4×");
    expect(zoomText(2, "pt-BR")).toBe("2×");
    expect(zoomText(3.02, "en")).toBe("3×");
  });
});
