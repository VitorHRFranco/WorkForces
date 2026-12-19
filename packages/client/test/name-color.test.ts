import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NAME_COLORS, nameColor } from "../src/office/name-color";

const theme = readFileSync(new URL("../src/theme/theme.css", import.meta.url), "utf8");
const token = (name: string) => new RegExp(`--wf-${name}: (#[0-9a-f]{6});`).exec(theme)![1]!;
const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number];
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};
const distance = (a: string, b: string) => Math.hypot(...rgb(a).map((value, at) => value - rgb(b)[at]!));

describe("a cor do nome no chat (#98)", () => {
  it("é sempre a mesma para a pessoa, e dez pessoas seguidas têm dez cores", () => {
    expect(nameColor(7)).toBe(nameColor(7));
    expect(new Set(Array.from({ length: NAME_COLORS.length }, (_, id) => nameColor(id + 1))).size).toBe(10);
  });

  it("todas, e o lilás da menção, se leem no fundo escuro", () => {
    for (const color of [...NAME_COLORS, token("lilas")]) expect(contrast(color, token("escuro")), color).toBeGreaterThan(6);
  });

  it("nenhuma se confunde com o lilás da menção nem com outra", () => {
    const all = [token("lilas"), ...NAME_COLORS];
    for (const [at, a] of all.entries()) for (const b of all.slice(at + 1)) expect(distance(a, b), `${a} e ${b}`).toBeGreaterThan(0.2);
  });
});
