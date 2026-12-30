import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const themeCss = readFileSync(fileURLToPath(new URL("../src/theme/theme.css", import.meta.url)), "utf8");
const fontsDir = new URL("../public/fonts/", import.meta.url);

describe("fontes e cores da base (#29)", () => {
  it("cada url() de theme.css aponta para um woff2 que existe", () => {
    const urls = [...themeCss.matchAll(/url\("\/fonts\/([^"]+)"\)/g)].map((match) => match[1]!);
    expect(urls).toHaveLength(6);
    for (const name of urls) {
      const file = fileURLToPath(new URL(name, fontsDir));
      expect(existsSync(file), name).toBe(true);
      expect(readFileSync(file).subarray(0, 4).toString("latin1"), name).toBe("wOF2");
    }
  });

  it("cada família tem a sua licença", () => {
    for (const name of ["OFL-Fredoka.txt", "OFL-PatrickHand.txt", "OFL-JetBrainsMono.txt", "OFL-JuliaMono.txt"]) {
      const file = fileURLToPath(new URL(name, fontsDir));
      expect(existsSync(file), name).toBe(true);
      expect(readFileSync(file, "utf8").toUpperCase(), name).toContain("SIL OPEN FONT LICENSE");
    }
  });

  it("as cores da base estão em :root", () => {
    for (const declaration of ["--wf-bg: #1b1e1f", "--wf-ink: #1f2324", "--wf-amarelo: #ffe24a", "--wf-escolhido: #fbfaf5"]) {
      expect(themeCss).toContain(declaration);
    }
  });
});
