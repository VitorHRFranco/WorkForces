import type { Lang } from "@workforces/protocol";

/** O zoom do escritório (#138): qualquer tamanho entre os dois limites. */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const NORMAL_ZOOM = 2;

/** Andar mais que isto, em px da tela, com o botão apertado é arrastar o mapa; até aí é um clique. */
export const DRAG_PX = 6;

/** Um passo da roda, em px, e quanto ele aproxima. */
const NOTCH_PX = 100;
const NOTCH_LOG = Math.log(1.1);
const LINES_PER_NOTCH = 3;
/** A pinça chega como a roda com Ctrl, em passos bem menores: assim a imagem abre junto com os dedos. */
const PINCH = 10;

/** O deslize da roda: a cada `GLIDE_MS`, o que falta cai para um terço. */
const GLIDE_MS = 30;
/** Faltando menos que isto (0,5%), chegou. */
const GLIDE_END = 0.005;

const clamp = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** O tamanho depois de um movimento da roda ou da pinça: anda na proporção dele, e para nas pontas. */
export function wheelZoom(zoom: number, { deltaY, deltaMode, ctrlKey }: Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">): number {
  let px = deltaMode === 0 ? deltaY : (deltaY * NOTCH_PX) / LINES_PER_NOTCH;
  // Ctrl com a roda de um mouse já vem num passo inteiro.
  if (ctrlKey) px = Math.max(-NOTCH_PX, Math.min(NOTCH_PX, px * PINCH));
  return clamp(zoom * Math.exp((-px / NOTCH_PX) * NOTCH_LOG));
}

/** O tamanho depois de uma tecla: o próximo inteiro. O que se lê como "2×" na tela conta como 2. */
export function keyZoom(zoom: number, direction: 1 | -1): number {
  const read = Math.round(zoom * 10) / 10;
  return clamp(direction === 1 ? Math.floor(read) + 1 : Math.ceil(read) - 1);
}

/** O tamanho no quadro seguinte do deslize; chega exatamente no alvo. */
export function glide(zoom: number, target: number, deltaMs: number): number {
  const left = Math.log(target / zoom) * Math.exp(-deltaMs / GLIDE_MS);
  return Math.abs(left) < GLIDE_END ? target : target * Math.exp(-left);
}

/** O que a tecla faz com o zoom: aproximar, afastar ou voltar ao normal. */
export function zoomKey(key: string): "in" | "out" | "reset" | null {
  if (key === "+" || key === "=") return "in";
  if (key === "-") return "out";
  return key === "0" ? "reset" : null;
}

/** Nomes, balões e avisos: de longe, ficam do tamanho que têm no zoom normal; de perto, crescem com o mapa. */
export function labelScale(zoom: number): number {
  return Math.max(1, NORMAL_ZOOM / zoom);
}

/** "1,4×", "1.4×" ou "2×". */
export function zoomText(zoom: number, lang: Lang): string {
  return `${(Math.round(zoom * 10) / 10).toLocaleString(lang)}×`;
}
