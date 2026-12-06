import { retranslate, translate, type AppBridge, type Lang, type MessageKey } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";

/** O idioma da página (#39), lido do app ao abrir e trocado quando a pessoa escolhe outro (em qualquer janela). */
let current: Lang = "en";
const listeners = new Set<() => void>();
/** A ponte do app, guardada pelo initLanguage (este módulo não lê `window` ao carregar: os testes rodam sem ele). */
let appLanguage: AppBridge["language"] | null = null;

export function lang(): Lang {
  return current;
}

/** Troca o idioma da página e redesenha quem ouve. Os testes usam para fixar um idioma. */
export function setLang(next: Lang): void {
  if (next === current) return;
  current = next;
  markPage();
  for (const listener of listeners) listener();
}

/** O `lang` da página acompanha o idioma: leitor de tela e corretor do chat usam o certo. */
function markPage(): void {
  if (typeof document !== "undefined") document.documentElement.lang = current;
}

/** Ouve as trocas de idioma fora do Preact (a cena do Phaser); devolve como parar de ouvir. */
export function onLangChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** O texto da chave no idioma de agora. Componentes chamam direto: o `App` redesenha a árvore quando o idioma muda. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  return translate(current, key, vars);
}

/**
 * Um texto guardado (erro, aviso; do app ou desta página) no idioma de agora (#41): quem guardou o texto num idioma e o
 * mostra depois de uma troca ao vivo vê a mesma mensagem no idioma novo.
 */
export function localize(text: string): string {
  return retranslate(text, current);
}

/** O idioma de agora; o componente que usa redesenha quando ele muda. */
export function useLang(): Lang {
  const [, force] = useState(0);
  useEffect(() => {
    const listener = () => force((n) => n + 1);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);
  return current;
}

/** Lê o idioma do app antes da primeira tela e passa a ouvir as trocas. */
export async function initLanguage(language: AppBridge["language"]): Promise<void> {
  appLanguage = language;
  try {
    current = await language.get();
  } catch {
    current = "en";
  }
  markPage();
  language.onChanged(setLang);
}

/** Troca o idioma do app inteiro (a página, a bandeja e as mensagens do processo principal). */
export function chooseLanguage(next: Lang): void {
  void appLanguage?.set(next).then(setLang, () => undefined);
}
