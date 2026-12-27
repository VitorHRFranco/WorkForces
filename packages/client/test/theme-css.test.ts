import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PAPERS } from "../src/theme/postit-class";

const read = (name: string) => readFileSync(fileURLToPath(new URL(`../src/theme/${name}`, import.meta.url)), "utf8");
const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const postitCss = read("postit.css");
const themeCss = read("theme.css");
/** Os blocos `seletor { corpo }` de primeiro nível, sem comentários. */
const rules = (css: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));

describe("CSS do post-it (#29)", () => {
  it("a cor do post-it vence o reset de botão", () => {
    expect(rules(postitCss).some((rule) => rule.selector.split(",").some((s) => s.trim() === ".wf-postit.wf-postit") && /(^|;|\s)color\s*:/.test(rule.body))).toBe(true);
  });

  it("nenhum reset de botão sem :where", () => {
    for (const css of [postitCss, themeCss]) {
      for (const rule of rules(css)) {
        for (const selector of rule.selector.split(",")) {
          const bare = selector.replace(/:where\([^)]*\)/g, "");
          expect(/(^|[\s>+~])button\b/.test(bare), selector).toBe(false);
        }
      }
    }
  });

  it("cada papel define --paper", () => {
    for (const paper of PAPERS) {
      expect(rules(postitCss).some((rule) => rule.selector.split(",").some((s) => s.trim() === `.wf-p-${paper}`) && rule.body.includes("--paper:")), paper).toBe(true);
    }
  });
});

describe("sem borda no item com o foco do teclado (#150)", () => {
  const sheets = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".css"));

  it("o tema tira a borda do navegador de tudo, sem vencer a borda de um item escolhido", () => {
    const rule = rules(themeCss).find(({ selector }) => selector === ":where(:focus)");
    expect(rule?.body).toMatch(/outline:\s*none/);
  });

  it("nenhum estilo do app desenha uma borda no foco", () => {
    expect(sheets.length).toBeGreaterThan(5);
    for (const name of sheets) {
      for (const { selector, body } of rules(readFileSync(join(SRC, name), "utf8"))) {
        if (/:focus/.test(selector)) expect(/outline:(?!\s*none)/.test(body), `${name}: ${selector}`).toBe(false);
      }
    }
  });
});
