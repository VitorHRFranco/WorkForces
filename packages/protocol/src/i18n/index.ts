import { en } from "./en.js";
import { ptBR } from "./pt-BR.js";

/** Os idiomas do app (#39): o inglês é o padrão; o português (Brasil) é a opção. */
export type Lang = "en" | "pt-BR";
export const LANGS: readonly Lang[] = ["en", "pt-BR"];

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

/** Um catálogo por idioma, com as mesmas chaves (o do português é tipado pelo do inglês: chave faltando não compila). */
export const CATALOGS: Record<Lang, Messages> = { en, "pt-BR": ptBR };

export function isLang(value: unknown): value is Lang {
  return value === "en" || value === "pt-BR";
}

/** O texto da chave no idioma, com cada `{nome}` trocado pelo valor; uma variável que não veio fica como está. */
export function translate(lang: Lang, key: MessageKey, vars: Record<string, string | number> = {}): string {
  const text = CATALOGS[lang][key] ?? en[key];
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/**
 * O idioma do app: a escolha salva vale; sem ela (ou inválida), segue o primeiro idioma do sistema — português se ele for
 * português (qualquer variante), inglês para o resto.
 */
export function pickLanguage(saved: unknown, systemLanguages: readonly string[]): Lang {
  if (isLang(saved)) return saved;
  return systemLanguages[0]?.toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}
