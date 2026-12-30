import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { TERMINAL_FONT } from "../src/terminal/fonts";

const file = (name: string) => fileURLToPath(new URL(`../public/fonts/${name}`, import.meta.url));

/** Os nomes das tabelas do woff2, na ordem do formato (W3C WOFF2, 5.2); as que vão com o nome por extenso usam o 63. */
const KNOWN_TAGS = "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill";

/** O bastante de um woff2 para o teste: a largura de cada caractere, em relação ao tamanho da letra, e os nomes das tabelas. */
function readFont(name: string): { widths: Map<number, number>; tables: Set<string>; family: string } {
  const data = readFileSync(file(name));
  let at = 48;
  const varint = () => {
    let value = 0;
    for (;;) {
      const byte = data[at++]!;
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
  };
  const directory: { tag: string; size: number }[] = [];
  for (let i = 0; i < data.readUInt16BE(12); i++) {
    const flags = data[at++]!;
    let tag = KNOWN_TAGS.slice((flags & 63) * 5, (flags & 63) * 5 + 4);
    if ((flags & 63) === 63) tag = data.toString("latin1", at, (at += 4));
    const length = varint();
    // Só glyf e loca vão transformadas (versão 0); nas outras, 0 é "como está".
    const transformed = tag === "glyf" || tag === "loca" ? flags >> 6 === 0 : flags >> 6 !== 0;
    directory.push({ tag, size: transformed ? varint() : length });
  }
  const body = brotliDecompressSync(data.subarray(at, at + data.readUInt32BE(20)));
  const tables = new Map<string, Buffer>();
  let offset = 0;
  for (const { tag, size } of directory) tables.set(tag, body.subarray(offset, (offset += size)));

  const unitsPerEm = tables.get("head")!.readUInt16BE(18);
  const metrics = tables.get("hhea")!.readUInt16BE(34);
  const hmtx = tables.get("hmtx")!;
  const width = (glyph: number) => hmtx.readUInt16BE(Math.min(glyph, metrics - 1) * 4) / unitsPerEm;

  const cmap = tables.get("cmap")!;
  const widths = new Map<number, number>();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const table = cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4));
    if (table.readUInt16BE(0) === 12) {
      for (let group = 0; group < table.readUInt32BE(12); group++) {
        const [start, end, first] = [0, 4, 8].map((field) => table.readUInt32BE(16 + group * 12 + field)) as [number, number, number];
        for (let code = start; code <= end; code++) widths.set(code, width(first + code - start));
      }
    } else if (table.readUInt16BE(0) === 4) {
      const count = table.readUInt16BE(6) / 2;
      for (let segment = 0; segment < count; segment++) {
        const end = table.readUInt16BE(14 + segment * 2);
        const start = table.readUInt16BE(16 + (count + segment) * 2);
        const delta = table.readUInt16BE(16 + (count * 2 + segment) * 2);
        const rangeAt = 16 + (count * 3 + segment) * 2;
        const range = table.readUInt16BE(rangeAt);
        for (let code = start; code <= end && code !== 0xffff; code++) {
          const raw = range === 0 ? code : table.readUInt16BE(rangeAt + range + (code - start) * 2);
          const glyph = raw === 0 ? 0 : (raw + delta) & 0xffff;
          if (glyph !== 0) widths.set(code, width(glyph));
        }
      }
    }
  }

  const names = tables.get("name")!;
  let family = "";
  for (let i = 0; i < names.readUInt16BE(2); i++) {
    const record = names.subarray(6 + i * 12);
    if (record.readUInt16BE(0) !== 3 || record.readUInt16BE(6) !== 1) continue;
    const start = names.readUInt16BE(4) + record.readUInt16BE(10);
    family = Buffer.from(names.subarray(start, start + record.readUInt16BE(8))).swap16().toString("utf16le");
  }
  return { widths, tables: new Set(tables.keys()), family };
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** O que o Claude Code, o Codex e o Antigravity desenham (#170): caixas, blocos, as bolinhas giratórias e os símbolos avulsos. */
const SYMBOLS = [
  ...range(0x2500, 0x257f),
  ...range(0x2580, 0x259f),
  ...range(0x2800, 0x28ff),
  ...Array.from("⏺⏵⏸⏹⎿✻✽✶✢✳✱❆❯›▸▶☐☒☑✔✓✗✘✕●○◯◉◐◎◦•…←↑→↓↵↳↪⏎⇧⌘⌥⌃⇥⚠⚡★☆◆◇■□▪▲△▼▽◀▾⚙⚒∴※≡⋮⋯✦✧❙↻⟳⧉⬆⬇➜➤", (char) => char.codePointAt(0)!),
];
const FILES = ["jetbrains-mono-400.woff2", "jetbrains-mono-700.woff2", "workforces-symbols.woff2"];

describe("fontes do terminal (#170)", () => {
  const [regular, bold, symbols] = FILES.map(readFont) as [ReturnType<typeof readFont>, ReturnType<typeof readFont>, ReturnType<typeof readFont>];

  it("cada símbolo que as IAs usam está numa das duas fontes, no comum e no negrito", () => {
    for (const text of [regular, bold]) {
      const missing = SYMBOLS.filter((code) => !text.widths.has(code) && !symbols.widths.has(code));
      expect(String.fromCodePoint(...missing)).toBe("");
    }
  });

  it("tudo tem a largura de uma célula: nada empurra o resto da linha", () => {
    const odd = [regular, bold, symbols].flatMap((font) => [...font.widths].filter(([code, width]) => code >= 0x20 && Math.abs(width - 0.6) > 0.0005 && width !== 0).map(([code]) => code.toString(16)));
    expect(odd).toEqual([]);
  });

  it("os acentos e a pontuação do português estão na fonte do texto", () => {
    for (const char of "áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇªº“”‘’«»§°€") expect(regular.widths.has(char.codePointAt(0)!), char).toBe(true);
  });

  it("sem ligaduras: “->” e “!=” ficam com duas letras, como no agente", () => {
    for (const font of [regular, bold, symbols]) expect(font.tables.has("GSUB")).toBe(false);
  });

  it("o recorte tem nome próprio (a licença reserva o da JuliaMono), a licença junto, e o app cresce pouco", () => {
    expect(symbols.family).toBe("WorkForces Symbols");
    expect(regular.family).toBe("JetBrains Mono");
    expect(readFileSync(file("OFL-JuliaMono.txt"), "utf8")).toContain("Reserved Font Name JuliaMono");
    expect(FILES.reduce((sum, name) => sum + statSync(file(name)).size, 0)).toBeLessThan(500 * 1024);
  });

  it("o terminal usa as duas, nesta ordem", () => {
    expect(TERMINAL_FONT.startsWith('"JetBrains Mono", "WorkForces Symbols", ')).toBe(true);
  });
});
