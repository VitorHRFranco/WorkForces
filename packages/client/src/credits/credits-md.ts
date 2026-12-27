/**
 * Um leitor de Markdown pequeno, só para o que o `assets/CREDITS.md` usa: títulos, parágrafos, listas, links, `código`
 * e **negrito**. O resultado são dados (a página monta nós Preact com eles): HTML cru nunca vira código, e só links http(s) viram link.
 */
export type Inline = { kind: "text"; text: string } | { kind: "code"; text: string } | { kind: "strong"; text: string } | { kind: "link"; text: string; href: string };

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3; content: Inline[] }
  | { kind: "paragraph"; content: Inline[] }
  | { kind: "list"; items: Inline[][] };

const SAFE_HREF = /^https?:\/\//i;

/** O fim do `(...)` de um link, contando parênteses dentro dele; -1 se não fecha. */
function closingParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return i;
  }
  return -1;
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let plain = "";
  const push = (part: Inline) => {
    if (plain) out.push({ kind: "text", text: plain });
    plain = "";
    out.push(part);
  };
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (char === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i) {
        push({ kind: "code", text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    } else if (char === "*" && text.startsWith("**", i)) {
      const end = text.indexOf("**", i + 2);
      if (end > i + 2) {
        push({ kind: "strong", text: text.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    } else if (char === "[") {
      const close = text.indexOf("]", i + 1);
      if (close > i && text[close + 1] === "(") {
        const end = closingParen(text, close + 1);
        if (end > close) {
          const label = text.slice(i + 1, close);
          const href = text.slice(close + 2, end).trim();
          // Só http(s): javascript:, data: e o resto viram o texto do link, sem link.
          if (SAFE_HREF.test(href)) push({ kind: "link", text: label, href });
          else plain += label;
          i = end + 1;
          continue;
        }
      }
    }
    plain += char;
    i++;
  }
  if (plain) out.push({ kind: "text", text: plain });
  // Texto colado ao texto (link recusado no meio) vira um pedaço só.
  return out.reduce<Inline[]>((merged, part) => {
    const last = merged.at(-1);
    if (last?.kind === "text" && part.kind === "text") merged[merged.length - 1] = { kind: "text", text: last.text + part.text };
    else merged.push(part);
    return merged;
  }, []);
}

export function parseCredits(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  // Todas as decisões olham a linha sem a indentação (a mesma que o parágrafo usa): uma linha que nenhum bloco aceita e que o
  // parágrafo recusasse deixaria o laço parado na mesma linha para sempre, travando o app ao abrir.
  const at = (index: number): string => lines[index]!.trimStart();
  const startsBlock = (text: string): boolean => /^(#{1,6}\s|[-*]\s|```)/.test(text);
  while (i < lines.length) {
    const line = at(i);
    if (line === "") {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !at(i).startsWith("```")) body.push(lines[i++]!);
      i++;
      blocks.push({ kind: "paragraph", content: [{ kind: "code", text: body.join("\n") }] });
      continue;
    }
    // "####" e mais fundo ficam no nível 3 (o mais fundo que a janela mostra), em vez de virar texto com os "#".
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: "heading", level: Math.min(3, heading[1]!.length) as 1 | 2 | 3, content: parseInline(heading[2]!.trim()) });
      i++;
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      const items: Inline[][] = [];
      while (i < lines.length && /^[-*]\s+/.test(at(i))) items.push(parseInline(at(i++).replace(/^[-*]\s+/, "")));
      blocks.push({ kind: "list", items });
      continue;
    }
    // O parágrafo sempre leva a linha de agora: o laço avança mesmo que algo escape das regras acima.
    const text: string[] = [lines[i++]!.trim()];
    while (i < lines.length && at(i) !== "" && !startsBlock(at(i))) text.push(lines[i++]!.trim());
    blocks.push({ kind: "paragraph", content: parseInline(text.join(" ")) });
  }
  return blocks;
}

/**
 * O CREDITS.md nas duas partes da janela: as categorias com os nomes, e o que vem na última seção (de onde veio cada coisa e as
 * licenças), que fica recolhido. O título do arquivo sai, porque a janela já tem o dela.
 */
export function splitCredits(md: string): { people: Block[]; licenses: Block[] } {
  const blocks = parseCredits(md).filter((block) => block.kind !== "heading" || block.level > 1);
  const last = blocks.findLastIndex((block) => block.kind === "heading");
  return { people: blocks.slice(0, last), licenses: blocks.slice(last + 1) };
}
