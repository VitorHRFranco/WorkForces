import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PAPERS } from "../src/theme/postit-class";

const read = (name: string) => readFileSync(fileURLToPath(new URL(`../src/theme/${name}`, import.meta.url)), "utf8");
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

/** Peso [ids, classes, elementos] de um seletor simples; :where() não conta, :not(x) conta como x. */
function specificity(selector: string): [number, number, number] {
  const s = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, "").replace(/:not\(([^()]*)\)/g, " $1");
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes = (s.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
  const elements = (s.match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return [ids, classes, elements];
}
const weight = ([a, b, c]: [number, number, number]) => a * 10000 + b * 100 + c;

describe("botões do modal (#29)", () => {
  const styles = rules(readFileSync(fileURLToPath(new URL("../src/styles.css", import.meta.url)), "utf8"));
  const pick = (needle: string) => styles.find((rule) => rule.selector.includes(needle) && rule.body.includes("background"))!.selector;

  it("a ação principal (amarela) pesa mais que a regra geral dos botões do modal", () => {
    const general = pick("button:where");
    const primary = pick("button.wf-primary");
    expect(weight(specificity(primary)), `${primary} vs ${general}`).toBeGreaterThan(weight(specificity(general)));
  });
});
