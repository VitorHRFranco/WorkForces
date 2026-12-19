import type { FileId } from "../release.ts";

export const SCENES = ["join", "customize", "call-agent", "my-agents", "rename", "watch-colleague", "chat"] as const;
export type Scene = (typeof SCENES)[number];

/** Um parágrafo; o que está entre crases sai como código. */
type Text = string;

export interface SiteText {
  lang: "en" | "pt-BR";
  title: string;
  description: string;
  nav: { label: string; demos: string; how: string; host: string; install: string; questions: string };
  other: { label: string; lang: "en" | "pt-BR" };
  hero: { title: string; lead: string; imageAlt: string };
  download: { windows: string; linux: string; other: string; otherNote: string; alsoWindows: string; alsoLinux: string; all: string; version: (version: string, size: string) => string };
  demos: { title: string; scenes: Record<Scene, { tab: string; text: Text }> };
  tour: { title: string; text: Text };
  how: { title: string; items: { title: string; text: Text }[] };
  host: { title: string; ways: { title: string; text: Text[] }[] };
  install: { title: string; files: Record<FileId, string>; windows: Text[]; linux: Text[]; ai: { title: string; text: Text[] } };
  questions: { title: string; items: { q: string; a: Text }[] };
  footer: { source: string; license: string; art: string; fonts: string };
}
