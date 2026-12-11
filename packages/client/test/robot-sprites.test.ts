import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ROBOT_ACCESSORIES, ROBOT_COLORS } from "@workforces/protocol";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";

const sprite = (name: string) => PNG.sync.read(readFileSync(fileURLToPath(new URL(`../public/sprites/${name}.png`, import.meta.url))));

describe("sprites do robô (#75)", () => {
  it("uma folha 48×28 (2 quadros) por cor", () => {
    for (const color of ROBOT_COLORS) {
      const png = sprite(`robot-${color}`);
      expect([png.width, png.height], color).toEqual([48, 28]);
    }
  });

  it("a cor classic é o robô de sempre", () => {
    expect(sprite("robot-classic").data.equals(sprite("robot").data)).toBe(true);
  });

  it("cada acessório tem 48×28, fundo transparente e algum pixel nos dois quadros", () => {
    for (const accessory of ROBOT_ACCESSORIES.filter((name) => name !== "none")) {
      const png = sprite(`robot-acc-${accessory}`);
      expect([png.width, png.height], accessory).toEqual([48, 28]);
      const alpha = (x: number, y: number) => png.data[(y * png.width + x) * 4 + 3]!;
      expect(alpha(0, 27), accessory).toBe(0);
      expect(alpha(47, 27), accessory).toBe(0);
      const painted = (from: number) => {
        for (let y = 0; y < 28; y++) for (let x = from; x < from + 24; x++) if (alpha(x, y) > 0) return true;
        return false;
      };
      expect(painted(0) && painted(24), accessory).toBe(true);
    }
  });
});
