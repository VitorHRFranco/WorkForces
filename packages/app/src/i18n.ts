import { translate, type Lang, type MessageKey } from "@workforces/protocol";

/** O idioma do app no processo principal (#39). O main.ts define na subida (perfil, `WF_LANG` ou o Windows) e a cada troca. */
let current: Lang = "en";

export function appLanguage(): Lang {
  return current;
}

export function setAppLanguage(lang: Lang): void {
  current = lang;
}

/** A mensagem no idioma de agora: o que o processo principal mostra ou manda para a página. Os logs de diagnóstico não passam por aqui. */
export function tr(key: MessageKey, vars?: Record<string, string | number>): string {
  return translate(current, key, vars);
}
