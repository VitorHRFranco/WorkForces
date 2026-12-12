import { describe, expect, it } from "vitest";
import { DoorRule } from "../src/audio/door-rule";

describe("DoorRule (#65)", () => {
  it("toca quando outra pessoa entra, mas nunca para a própria entrada nem na carga inicial", () => {
    let now = 1_000;
    const rule = new DoorRule(() => now);

    expect(rule.shouldPlay("ana", true, false)).toBe(false);
    expect(rule.shouldPlay("bia", false, true)).toBe(false);
    expect(rule.shouldPlay("bia", false, false)).toBe(true);
  });

  it("não toca quando a mesma pessoa sai e volta em 5 s, mas toca quando volta em 20 s", () => {
    let now = 10_000;
    const rule = new DoorRule(() => now);

    rule.onLeft("bia");
    now += 5_000;
    expect(rule.shouldPlay("bia", false, false)).toBe(false);

    rule.onLeft("bia");
    now += 20_000;
    expect(rule.shouldPlay("bia", false, false)).toBe(true);
  });

  it("dez entradas em 1 s tocam apenas uma porta", () => {
    let now = 0;
    const rule = new DoorRule(() => now);

    let played = 0;
    for (let i = 0; i < 10; i++) {
      now = i * 100;
      if (rule.shouldPlay(`pessoa-${i}`, false, false)) played++;
    }
    expect(played).toBe(1);

    // Passados 2 s desde a última porta que tocou, volta a tocar.
    now = 2_000;
    expect(rule.shouldPlay("pessoa-10", false, false)).toBe(true);
  });
});
