import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";

const logo = fileURLToPath(new URL("../public/brand/logo.svg", import.meta.url));
const icon = fileURLToPath(new URL("../../app/release/icon.png", import.meta.url));
const windowIcon = fileURLToPath(new URL("../public/brand/logo-48.png", import.meta.url));
const main = fileURLToPath(new URL("../../app/src/main.ts", import.meta.url));

describe("logo da caneca (#29)", () => {
  it("o logo.svg é o pixel art 48×48, sem script nem link", () => {
    expect(existsSync(logo)).toBe(true);
    const svg = readFileSync(logo, "utf8");
    expect(svg).toContain('viewBox="0 0 48 48"');
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain("<title>WorkForces</title>");
    expect(svg).not.toMatch(/<script|href/i);
  });

  it("o ícone do instalador tem 256×256, com o canto transparente e o centro opaco", () => {
    const png = PNG.sync.read(readFileSync(icon));
    expect([png.width, png.height]).toEqual([256, 256]);
    const alpha = (x: number, y: number) => png.data[(y * png.width + x) * 4 + 3];
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(128, 128)).toBe(255);
  });

  it("a janela usa a caneca em 48×48 (o nativeImage não lê SVG), e a bandeja continua com o robô", () => {
    const png = PNG.sync.read(readFileSync(windowIcon));
    expect([png.width, png.height]).toEqual([48, 48]);
    expect(png.data[(24 * 48 + 24) * 4 + 3]).toBe(255);
    const source = readFileSync(main, "utf8");
    expect(source).toMatch(/new BrowserWindow\(\{[^}]*icon: windowIcon/s);
    expect(source).toMatch(/new Tray\(trayIcon/);
  });
});
