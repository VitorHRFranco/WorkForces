import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCredits, parseInline, type Block, type Inline } from "../src/credits/credits-md";

const credits = readFileSync(fileURLToPath(new URL("../../../assets/CREDITS.md", import.meta.url)), "utf8");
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

  it("a tabela do LPC: o | dentro de um link não separa célula", () => {
    const tables = parseCredits(credits).filter((block): block is Extract<Block, { kind: "table" }> => block.kind === "table");
    const row = tables.flatMap((table) => table.rows).find((cells) => textOf(cells[0]!).startsWith("Lighting, Floor"));
    expect(row).toBeDefined();
    expect(row).toHaveLength(3);
    expect(row![2]!.filter((part) => part.kind === "link")).toHaveLength(2);
  });

  it("as seções novas: fontes e logos das IAs", () => {
    const headings = parseCredits(credits)
      .filter((block): block is Extract<Block, { kind: "heading" }> => block.kind === "heading")
      .map((block) => textOf(block.content));
    expect(headings).toContain("Fontes (SIL Open Font License 1.1)");
    expect(headings).toContain("Logos das IAs");
  });

  it("um [ solto numa célula não junta as células; \\| é um | dentro da célula", () => {
    const [table] = parseCredits(["| a | b | c |", "|---|---|---|", "| [nota | x | y |", "| a \\| b | 2 | 3 |"].join("\n"));
    expect(table).toMatchObject({ kind: "table" });
    const rows = (table as Extract<Block, { kind: "table" }>).rows.map((row) => row.map(textOf));
    expect(rows).toEqual([
      ["[nota", "x", "y"],
      ["a | b", "2", "3"],
    ]);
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
