import { describe, expect, it } from "vitest";
import { fallCurve } from "../src/audio/music-player";

describe("a música que some (#125)", () => {
  it("parte do volume em que está e cai mais no começo: o ouvido ouve uma descida por igual, sem ficar alta até o fim", () => {
    const curve = [...fallCurve(0.4)];
    expect(curve[0]).toBeCloseTo(0.4);
    expect(curve.at(-1)).toBe(0);
    for (let i = 1; i < curve.length; i++) expect(curve[i]!).toBeLessThan(curve[i - 1]!);
    // Na metade do tempo já está em um quarto; em linha reta, estaria na metade.
    expect(curve[(curve.length - 1) / 2]!).toBeCloseTo(0.1);
  });
});
