import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = fileURLToPath(new URL("../src", import.meta.url));
const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx")).map((file) => join(src, file));
/** Os menus do botão direito pintam os próprios botões pela classe do menu. */
const OWN_STYLE = ["agent-context-menu.tsx", "desk-context-menu.tsx"];

describe("nada no visual antigo", () => {
  it("todo botão é um post-it ou tem a própria classe: sem isso, sai azul e liso", () => {
    const bare = files
      .filter((file) => !OWN_STYLE.some((name) => file.endsWith(name)))
      .flatMap((file) => [...readFileSync(file, "utf8").matchAll(/<button\b(?:=>|[^>])*>/g)].filter(([tag]) => !/\bclass=/.test(tag)).map(([tag]) => `${relative(src, file)}: ${tag.replace(/\s+/g, " ").slice(0, 80)}`));
    expect(bare).toEqual([]);
  });

  it("o cartão antigo não é mais usado", () => {
    expect(files.filter((file) => /class="card"/.test(readFileSync(file, "utf8"))).map((file) => relative(src, file))).toEqual([]);
  });
});
