import { z } from "zod";
import type { SoundPrefs } from "./app-bridge.js";
import { itemOf } from "./decor-catalog.js";
import { inZone, type MapProp, type OfficeMap, type Point } from "./map.js";

// A música do lounge (#125): onde ela toca, o aparelho de som em cima da mesa e a faixa de agora, que é a mesma para todos. O servidor
// só guarda qual é e desde quando: as músicas (`LOUNGE_TRACKS`) vêm com o app.

/** Quanto se afastar da área para a música parar: quem está parado na borda não a liga e desliga. */
export const MUSIC_LEAVE_PX = 24;

/** Quem está em `at` ouve a música? `wasIn`: já ouvia. */
export function inMusic(map: Pick<OfficeMap, "music">, at: Point, wasIn: boolean): boolean {
  return map.music.some((area) => inZone(area, at, wasIn ? MUSIC_LEAVE_PX : 0));
}

/** É um aparelho de som (toca-discos, rádio, toca-fitas ou caixa de som) na mesa dele? */
export function isMusicPiece(sprite: string): boolean {
  return itemOf(sprite)?.item.id === "music";
}

/** O aparelho que mostra a música e troca a faixa: o primeiro dentro de uma área; null num mapa sem ele. */
export function musicPieceOf(map: Pick<OfficeMap, "music" | "props">): MapProp | null {
  return map.props.find((prop) => isMusicPiece(prop.sprite) && inMusic(map, prop, false)) ?? null;
}

/** Ligada: ela só toca no lounge, então ninguém é pego de surpresa na própria mesa. */
export const DEFAULT_MUSIC: SoundPrefs = { on: true, volume: 0.4 };

/** O servidor guarda a faixa de agora e deixa quem está no lounge passar para outra (#125). */
export const FEATURE_MUSIC = "music";

const TrackId = z.string().max(40);
/** A faixa de agora: o id dela em `LOUNGE_TRACKS` e em que segundo está. */
export const MusicState = z.object({ track: TrackId, at: z.number().min(0) });
export type MusicState = z.infer<typeof MusicState>;

/**
 * Passa para a próxima faixa ou volta à anterior, para todos. `from` é a que a pessoa está vendo: se já não é a de agora, nada muda, e
 * dois cliques juntos passam uma só. Só vai a um servidor que anunciou `FEATURE_MUSIC`.
 */
export const MusicSkip = z.object({ type: z.literal("musicSkip"), to: z.enum(["next", "previous"]), from: TrackId });
/** Alguém passou a faixa; vai a todos. No fim de cada uma, a próxima entra sem aviso: o app faz a mesma conta (`trackAt`). */
export const MusicChanged = MusicState.extend({ type: z.literal("musicChanged") });

/** Onde a lista está `elapsed` segundos depois de `from`: no fim de uma faixa entra a próxima, e no da última, a primeira. */
export function trackAt(tracks: readonly { seconds: number }[], from: { index: number; at: number }, elapsed: number): { index: number; at: number } {
  const total = tracks.reduce((sum, { seconds }) => sum + seconds, 0);
  let { index } = from;
  // Um relógio que voltou não volta a música.
  let at = from.at + (Math.max(0, elapsed) % total);
  while (at >= tracks[index]!.seconds) {
    at -= tracks[index]!.seconds;
    index = (index + 1) % tracks.length;
  }
  return { index, at };
}

/** O intervalo entre duas trocas de faixa no escritório inteiro: clicar sem parar não vira barulho para os outros. */
export const MUSIC_GAP_MS = 1_000;
