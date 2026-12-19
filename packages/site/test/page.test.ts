import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderPage } from "../src/page.ts";
import { detectPlatform } from "../src/platform.ts";
import { SAMPLE_RELEASE } from "../src/release-sample.ts";
import { en } from "../src/text/en.ts";
import { ptBR } from "../src/text/pt-BR.ts";

describe.each([en, ptBR])("a página em $lang", (text) => {
  const html = renderPage(text, SAMPLE_RELEASE);

  it("mostra a versão, o tamanho e todos os downloads do release", () => {
    expect(html).toContain(text.download.version("0.0.0", "134 MB"));
    for (const file of Object.values(SAMPLE_RELEASE.files)) expect(html).toContain(`href="${file.url}"`);
    expect(html).not.toContain("ARM64");
  });

  it("não chama o WorkForces de código aberto: ele não é", () => {
    expect(html).not.toMatch(/open.source|source.available|código (aberto|livre|disponível)/i);
  });

  it("não carrega nada de fora", () => {
    const loaded = [...html.matchAll(/<(?:script|img|video|link rel="(?:icon|preload|stylesheet)")[^>]*? (?:src|href)="([^"]+)"/g)].map((match) => match[1]!);
    expect(loaded.length).toBeGreaterThan(8);
    expect(loaded.filter((url) => !url.startsWith("/"))).toEqual([]);
  });
});

// O WhatsApp não mostra a imagem quando ela é WebP ou pesada.
it("a imagem da prévia do link é um JPG de até 300 KB, com endereço completo", () => {
  const [, path] = renderPage(en, SAMPLE_RELEASE).match(/og:image" content="https:\/\/vitorhrfranco\.github\.io\/WorkForces\/([^"]+)"/)!;
  const image = readFileSync(new URL(`../public/${path}`, import.meta.url));
  expect(image.subarray(0, 3).toString("hex")).toBe("ffd8ff");
  expect(image.length).toBeLessThan(300 * 1024);
});

describe("o sistema de quem visita", () => {
  it.each([
    ["windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"],
    ["linux", "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"],
    ["other", "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"],
    ["other", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"],
    ["other", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"],
  ])("%s", (platform, userAgent) => {
    expect(detectPlatform(userAgent)).toBe(platform);
  });
});
