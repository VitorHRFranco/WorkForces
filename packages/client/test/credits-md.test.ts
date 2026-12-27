import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCredits, parseInline, type Block, type Inline } from "../src/credits/credits-md";

const read = (path: string) => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), "utf8");
const credits = read("assets/CREDITS.md");
const textOf = (content: Inline[]): string => content.map((part) => part.text).join("");

describe("o leitor do CREDITS.md", () => {
  it("títulos, parágrafos e listas", () => {
    expect(parseCredits("# A\n\ntexto")).toEqual([
      { kind: "heading", level: 1, content: [{ kind: "text", text: "A" }] },
      { kind: "paragraph", content: [{ kind: "text", text: "texto" }] },
    ]);
    const list = parseCredits("- um\n- dois");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "list", items: [[{ kind: "text", text: "um" }], [{ kind: "text", text: "dois" }]] });
  });

  it("links, código e negrito no meio do texto", () => {
    expect(parseInline("veja [LPC](https://x.org) e `a.png`").map((part) => part.kind)).toEqual(["text", "link", "text", "code"]);
    expect(parseInline("veja [LPC](https://x.org) e `a.png`")[1]).toEqual({ kind: "link", text: "LPC", href: "https://x.org" });
    expect(parseInline("**Fredoka**, de").map((part) => part.kind)).toEqual(["strong", "text"]);
  });

  it("HTML e links que não são http(s) viram texto, nunca código", () => {
    expect(parseCredits("<script>x</script>")).toEqual([{ kind: "paragraph", content: [{ kind: "text", text: "<script>x</script>" }] }]);
    expect(parseInline("[a](javascript:alert(1))")).toEqual([{ kind: "text", text: "a" }]);
  });

  it("títulos mais fundos que ### viram nível 3, não texto", () => {
    expect(parseCredits("#### fundo")).toEqual([{ kind: "heading", level: 3, content: [{ kind: "text", text: "fundo" }] }]);
  });

  it("linha indentada (sub-item, título, cerca de código) nunca trava o leitor", () => {
    expect(parseCredits("  - item")).toEqual([{ kind: "list", items: [[{ kind: "text", text: "item" }]] }]);
    expect(parseCredits("  # titulo")).toEqual([{ kind: "heading", level: 1, content: [{ kind: "text", text: "titulo" }] }]);
    expect(parseCredits(["  ```", "  x", "  ```"].join("\n"))).toEqual([{ kind: "paragraph", content: [{ kind: "code", text: "  x" }] }]);
  });
});

/** "Nome (apelido), Outro": cada nome e cada apelido, um a um. */
const namesOf = (list: string) => list.split(/[,()]/).map((name) => name.replace(/^\s*aka /, "").trim()).filter(Boolean);

// Os créditos são por categoria, não por peça (#156). As licenças da arte pedem o nome de cada artista: nenhum pode faltar.
describe("os créditos por categoria", () => {
  const missing = (names: string[]) => [...new Set(names)].filter((name) => !credits.toLowerCase().includes(name.toLowerCase()));

  it("como os de um jogo: cada categoria com os nomes de quem fez embaixo", () => {
    const blocks = parseCredits(credits);
    const categories = blocks.flatMap((block, index) => (block.kind === "heading" && block.level === 2 ? [{ title: textOf(block.content), next: blocks[index + 1] }] : []));
    expect(categories.map(({ title }) => title)).toEqual(["Criação", "Arte", "Música", "Sons", "Fontes", "Emojis das reações", "Logos das IAs", "Redução de ruído da voz"]);
    for (const { title, next } of categories) expect(next?.kind, title).toBe("list");
  });

  it("citam todos os artistas do LPC Revised", () => {
    const files = readdirSync(fileURLToPath(new URL("../../../assets/lpc", import.meta.url)), { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("Credits.txt"));
    const names = files.flatMap((file) => [...read(`assets/lpc/${file.replaceAll("\\", "/")}`).matchAll(/^\s*ARTIST\(S\):(.*)$/gm)].flatMap((line) => namesOf(line[1]!)));
    expect(names.length).toBeGreaterThan(100);
    expect(missing(names)).toEqual([]);
  });

  it("citam todos os artistas das peças do LPC Universal", () => {
    const rows = read("assets/ulpc/CREDITS.csv").trim().split("\n").slice(1);
    const names = rows.flatMap((row) => namesOf([...row.matchAll(/"([^"]*)"/g)][2]![1]!));
    expect(names.length).toBeGreaterThan(100);
    expect(missing(names)).toEqual([]);
  });

  it("dizem as licenças, e o texto que o RNNoise exige vai com o app", () => {
    for (const license of ["OGA-BY 3.0", "CC-BY 4.0", "CC0 1.0", "SIL Open Font License 1.1", "BSD 3-Clause", "MIT"]) expect(credits).toContain(license);
    const rnnoise = read("packages/client/public/licenses/rnnoise.txt");
    expect(rnnoise).toContain("Jean-Marc Valin");
    expect(rnnoise).toContain("Redistributions in binary form must reproduce the above copyright");
  });
});
