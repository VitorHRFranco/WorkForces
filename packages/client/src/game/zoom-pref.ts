import { bridge } from "../bridge";
import { NORMAL_ZOOM } from "./zoom";

/** A roda muda o zoom dezenas de vezes por segundo: grava só quando ele para. */
const SAVE_AFTER_MS = 500;

let current = NORMAL_ZOOM;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Lê o zoom guardado no perfil (#138), antes de a página abrir; sem resposta, fica o normal. */
export async function loadZoom(): Promise<void> {
  current = (await bridge?.prefs?.zoom?.get().catch(() => undefined)) ?? NORMAL_ZOOM;
}

export function savedZoom(): number {
  return current;
}

export function saveZoom(zoom: number): void {
  if (zoom === current) return;
  current = zoom;
  clearTimeout(timer);
  timer = setTimeout(() => void bridge?.prefs?.zoom?.set(zoom).catch(() => {}), SAVE_AFTER_MS);
}
