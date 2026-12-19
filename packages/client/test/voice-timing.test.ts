import { describe, expect, it } from "vitest";
import { levelOf, MAX_DELAY_S, Playout, TARGET_DELAY_S, VoiceGate } from "../src/voice/timing";

const FRAME = 0.02;

describe("Playout (#89)", () => {
  it("repetido ou atrasado não toca; perdido não para; o contador dá a volta", () => {
    const playout = new Playout();
    expect([65_533, 65_534, 65_534, 65_533, 1, 65_535, 2].map((seq) => playout.accept(seq, 0))).toEqual([true, true, false, false, true, false, true]);
  });

  it("quem reabre o app recomeça do zero e é ouvido", () => {
    const playout = new Playout();
    expect(playout.accept(500, 0)).toBe(true);
    expect(playout.accept(0, 100)).toBe(false);
    expect(playout.accept(0, 1_500)).toBe(true);
  });

  it("começa com a folga, emenda os pacotes e recomeça com folga depois do silêncio", () => {
    const playout = new Playout();
    expect(playout.schedule(10, FRAME)).toBeCloseTo(10 + TARGET_DELAY_S);
    expect(playout.schedule(10.01, FRAME)).toBeCloseTo(10 + TARGET_DELAY_S + FRAME);
    expect(playout.schedule(20, FRAME)).toBeCloseTo(20 + TARGET_DELAY_S);
  });

  it("depois de um engasgo, corta o atraso acumulado até voltar ao alvo", () => {
    const playout = new Playout();
    // Dois segundos de fala chegando de uma vez só.
    const played = Array.from({ length: 100 }, () => playout.schedule(5, FRAME)).filter((at) => at !== null);
    expect(Math.max(...played) - 5).toBeLessThanOrEqual(MAX_DELAY_S + FRAME);
    const next = [5.02, 5.1, 5.2, 5.3].map((now) => playout.schedule(now, FRAME));
    expect(next[0]).toBeNull();
    expect(next.at(-1)! - 5.3).toBeLessThanOrEqual(TARGET_DELAY_S + 1e-9);
  });
});

describe("VoiceGate (#89)", () => {
  it("abre com a fala, segura o fim da palavra e fecha no silêncio", () => {
    const gate = new VoiceGate();
    expect(gate.open(0.0005)).toBe(false);
    expect(gate.open(0.1)).toBe(true);
    const tail = Array.from({ length: 30 }, () => gate.open(0.0005));
    expect(tail.slice(0, 19).every(Boolean)).toBe(true);
    expect(tail.at(-1)).toBe(false);
  });

  it("mede o volume do quadro", () => {
    expect(levelOf(new Float32Array(0))).toBe(0);
    expect(levelOf(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5);
  });
});
