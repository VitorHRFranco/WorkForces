import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCredits, parseInline, splitCredits, type Block, type Inline } from "../src/credits/credits-md";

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

// Só categoria e nome, e só de quem a licença pede (#156): a OGA-BY 3.0 pede o nome de cada artista das peças usadas.
describe("os créditos por categoria", () => {
  const { people, licenses } = splitCredits(credits);
  const shown = people.flatMap((block) => (block.kind === "list" ? block.items.map(textOf) : []));
  const missing = (names: string[]) => [...new Set(names)].filter((name) => !shown.some((line) => line.toLowerCase().includes(name.toLowerCase())));

  it("só as categorias, com os nomes embaixo e nenhuma explicação", () => {
    expect(people.map((block) => (block.kind === "heading" ? textOf(block.content) : block.kind))).toEqual(["Criação", "list", "Arte", "list", "Emojis", "list"]);
  });

  it("de onde veio e a licença ficam na parte das licenças", () => {
    const text = licenses.map((block) => (block.kind === "paragraph" ? textOf(block.content) : "")).join(" ");
    for (const part of ["LPC Revised", "LPC Universal", "OGA-BY 3.0", "Twemoji", "© Twitter, Inc. (X)", "CC-BY 4.0"]) expect(text).toContain(part);
  });

  it("citam os artistas do LPC Revised que fizeram as peças usadas", () => {
    const root = fileURLToPath(new URL("../../../assets/lpc", import.meta.url));
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/"));
    // Cada peça no Credits.txt da pasta: o nome, uma linha de traços e os artistas.
    const pieces = files
      .filter((file) => file.endsWith("/Credits.txt"))
      .flatMap((file) => [...read(`assets/lpc/${file}`).matchAll(/^(\S.*)\r?\n-+\r?\n\s*ARTIST\(S\):(.*)$/gm)].map((found) => ({ piece: found[1]!.trim(), names: namesOf(found[2]!) })));
    expect(pieces.length).toBeGreaterThan(100);
    const unused = ["Trough", "Dishes", "Kitchen Clutter", "Graffiti & Graffiti Elements"];
    for (const piece of unused) expect(files.filter((file) => file.includes(piece.split(" &")[0]!)), piece).toEqual([]);
    expect(missing(pieces.filter(({ piece }) => !unused.includes(piece)).flatMap(({ names }) => names))).toEqual([]);
  });

  it("citam os artistas das peças do LPC Universal", () => {
    const rows = read("assets/ulpc/CREDITS.csv").trim().split("\n").slice(1);
    const names = rows.flatMap((row) => namesOf([...row.matchAll(/"([^"]*)"/g)][2]![1]!));
    expect(names.length).toBeGreaterThan(100);
    expect(missing(names)).toEqual([]);
  });
});
