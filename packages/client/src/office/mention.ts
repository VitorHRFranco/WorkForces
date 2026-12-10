export type ChatPart = { kind: "text"; text: string } | { kind: "mention"; text: string; name: string };

const MAX_SUGGESTIONS = 5;
const MENTION_TOKEN = /(?<![\p{L}\p{N}])@([\p{L}\p{N}._-]{2,})/gu;
const MENTION_PREFIX = /(?<![\p{L}\p{N}])@([\p{L}\p{N}._-]*)$/u;
const TRAILING_PUNCT = /[._-]$/;

/**
 * Quebra uma mensagem do chat em texto comum e @menções (#61).
 * Compara o token inteiro sem diferenciar maiúsculas com os nomes presentes; pontuação colada no fim (`.`, `_`, `-`)
 * é tirada uma por vez para cobrir `@ana.` sem quebrar nomes que contêm ponto como `Bruno.S`.
 */
export function splitMentions(text: string, names: readonly string[]): ChatPart[] {
  if (text === "") return [];
  const byLower = new Map<string, string>();
  for (const name of names) {
    const key = name.toLocaleLowerCase();
    if (!byLower.has(key)) byLower.set(key, name);
  }
  if (byLower.size === 0) return [{ kind: "text", text }];

  const parts: ChatPart[] = [];
  const regex = new RegExp(MENTION_TOKEN.source, MENTION_TOKEN.flags);
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    let candidate = match[1]!;
    let found: string | undefined;
    while (candidate.length > 0) {
      found = byLower.get(candidate.toLocaleLowerCase());
      if (found !== undefined) break;
      if (!TRAILING_PUNCT.test(candidate)) break;
      candidate = candidate.slice(0, -1);
    }
    if (found === undefined) continue;

    const start = match.index;
    const end = start + 1 + candidate.length;
    if (start > cursor) parts.push({ kind: "text", text: text.slice(cursor, start) });
    parts.push({ kind: "mention", text: text.slice(start, end), name: found });
    cursor = end;
    regex.lastIndex = end;
  }
  if (cursor < text.length) parts.push({ kind: "text", text: text.slice(cursor) });
  return parts;
}

/** O texto menciona `name` (como token inteiro, sem diferenciar maiúsculas). */
export function mentions(text: string, name: string): boolean {
  if (name === "") return false;
  return splitMentions(text, [name]).some((part) => part.kind === "mention");
}

/**
 * Sugere até 5 nomes que começam pelo `@prefixo` logo antes do cursor, em ordem alfabética e sem o próprio nome (#61).
 * Retorna `start` (índice do `@`) e a lista, ou `null` se o cursor não está num `@prefixo` com sugestões.
 */
export function suggestNames(draft: string, caret: number, names: readonly string[], myName: string): { start: number; names: string[] } | null {
  const pos = Math.max(0, Math.min(caret, draft.length));
  const match = MENTION_PREFIX.exec(draft.slice(0, pos));
  if (!match) return null;

  const prefix = match[1]!.toLocaleLowerCase();
  const self = myName.toLocaleLowerCase();
  const seen = new Set<string>();
  const found: string[] = [];
  for (const name of names) {
    const lower = name.toLocaleLowerCase();
    if (lower === self || seen.has(lower) || !lower.startsWith(prefix)) continue;
    seen.add(lower);
    found.push(name);
  }
  if (found.length === 0) return null;
  found.sort((a, b) => a.localeCompare(b));
  return { start: match.index, names: found.slice(0, MAX_SUGGESTIONS) };
}

const NAME_REST = /^[\p{L}\p{N}._-]*/u;

/**
 * Troca o `@nome` que começa em `start` por `@nome ` e devolve o novo texto e a posição do cursor. Com o cursor no meio
 * de um nome já escrito, troca o nome inteiro: o resto dele depois do cursor não sobra no texto.
 */
export function completeMention(draft: string, start: number, caret: number, name: string): { text: string; caret: number } {
  const insert = `@${name} `;
  const end = caret + NAME_REST.exec(draft.slice(caret))![0].length;
  return { text: draft.slice(0, start) + insert + draft.slice(end), caret: start + insert.length };
}
