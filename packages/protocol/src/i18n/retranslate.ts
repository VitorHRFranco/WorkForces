import { CATALOGS, LANGS, translate, type Lang, type MessageKey } from "./index.js";

interface Pattern {
  key: MessageKey;
  regex: RegExp;
  names: string[];
}

/** Modelos com menos que isto de texto fixo (ex.: só "{text}") casariam com qualquer coisa: ficam de fora. */
const MIN_LITERAL = 4;
const CACHE_MAX = 200;

let patterns: Pattern[] | null = null;
const cache = new Map<string, string>();

function compile(): Pattern[] {
  const list: Pattern[] = [];
  for (const lang of LANGS) {
    for (const [key, template] of Object.entries(CATALOGS[lang]) as [MessageKey, string][]) {
      if (template.replace(/\{\w+\}/g, "").trim().length < MIN_LITERAL) continue;
      const names: string[] = [];
      const source = template
        .split(/(\{\w+\})/)
        .map((part) => {
          const variable = /^\{(\w+)\}$/.exec(part);
          if (!variable) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          names.push(variable[1]!);
          return "([\\s\\S]+?)";
        })
        .join("");
      list.push({ key, regex: new RegExp(`^${source}$`), names });
    }
  }
  // Texto fixo antes de modelo com variável: uma frase pronta nunca é lida como o modelo de outra.
  return list.sort((a, b) => a.names.length - b.names.length);
}

/**
 * Um texto do app guardado (um erro, um aviso) no idioma de agora (#41): reconhece de qual mensagem ele veio, em qualquer
 * idioma, e a escreve de novo em `to`, com as mesmas variáveis. Texto que não é de nenhuma mensagem volta como veio.
 */
export function retranslate(text: string, to: Lang): string {
  const cacheKey = `${to}\u0000${text}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached;
  patterns ??= compile();
  let result = text;
  for (const pattern of patterns) {
    const match = pattern.regex.exec(text);
    if (!match) continue;
    const vars: Record<string, string> = {};
    pattern.names.forEach((name, index) => (vars[name] = match[index + 1]!));
    result = translate(to, pattern.key, vars);
    break;
  }
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(cacheKey, result);
  return result;
}
