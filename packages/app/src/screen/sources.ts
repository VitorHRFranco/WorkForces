import type { ScreenSource } from "@workforces/protocol";

const MAX_NAME = 80;
export const THUMBNAIL = { width: 320, height: 180 };

/** O pedaço do `desktopCapturer` que interessa aqui. */
export interface RawSource {
  id: string;
  name: string;
  /** Só nos monitores, e nem todo sistema diz. */
  display_id?: string;
  thumbnail: { isEmpty(): boolean; toDataURL(): string };
}

/** "window:1234:0" e "window:1234:1" são a mesma janela: o último número muda conforme quem pergunta. */
const windowOf = (id: string): string => id.split(":").slice(0, 2).join(":");

/** A lista para a pessoa escolher: as janelas (menos as do próprio app) e depois as telas. */
export function listSources(raw: readonly RawSource[], own: readonly string[]): ScreenSource[] {
  const mine = new Set(own.map(windowOf));
  const sources = raw.flatMap(({ id, name, thumbnail }): ScreenSource[] => {
    const kind = id.startsWith("screen:") ? "screen" : "window";
    const title = name.trim();
    if (kind === "window" && (mine.has(windowOf(id)) || title === "")) return [];
    return [{ id, kind, name: title.slice(0, MAX_NAME), thumbnail: thumbnail.isEmpty() ? "" : thumbnail.toDataURL() }];
  });
  return [...sources.filter((source) => source.kind === "window"), ...sources.filter((source) => source.kind === "screen")];
}

/** O Windows 10 2004 foi o primeiro a separar o som de um programa do resto. */
const SOUND_BUILD = 19041;

/** Dá para mandar o som do computador sem o do próprio app? Com o do app, quem assiste ouviria a própria voz de volta. */
export function hasSound(platform: string, release: string): boolean {
  return platform === "win32" && Number(release.split(".")[2]) >= SOUND_BUILD;
}

/** No Wayland o app não pode listar as janelas: quem pergunta é o sistema. */
export function asksSystem(platform: string, env: Readonly<Record<string, string | undefined>>): boolean {
  if (platform !== "linux") return false;
  return env.XDG_SESSION_TYPE ? env.XDG_SESSION_TYPE === "wayland" : Boolean(env.WAYLAND_DISPLAY);
}
