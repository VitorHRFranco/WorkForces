import type { Appearance } from "@workforces/protocol";
import type { Rgba } from "../game/compose";
import { withHat, withPiece } from "./options";

/** As peças que têm miniatura no Personalizar (spec 10). */
export type ThumbKind = "hair" | "brows" | "beard" | "glasses" | "top" | "cardigan" | "suspenders" | "bowtie" | "legs" | "feet" | "hat" | "outfit";

/** Uma caixa em pixels do quadro; `x1`/`y1` exclusivos. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A região de cada peça: as camadas unidas e o lado mínimo do recorte (thumbs.py). */
const REGION: Record<ThumbKind, { slots: readonly string[]; minSide: number }> = {
  hair: { slots: ["head", "hair", "hair-behind"], minSide: 26 },
  brows: { slots: ["head"], minSide: 26 },
  beard: { slots: ["head"], minSide: 26 },
  glasses: { slots: ["head"], minSide: 26 },
  top: { slots: ["top"], minSide: 26 },
  cardigan: { slots: ["top"], minSide: 26 },
  suspenders: { slots: ["top"], minSide: 26 },
  bowtie: { slots: ["top"], minSide: 26 },
  legs: { slots: ["legs"], minSide: 26 },
  feet: { slots: ["feet"], minSide: 18 },
  // O chapéu e o outfit no mesmo tamanho em todas as opções, com e sem chapéu alto. O outfit mostra a pessoa inteira, sem escala.
  hat: { slots: ["head", "hat"], minSide: 36 },
  outfit: { slots: ["body", "head", "top", "legs", "feet", "hat"], minSide: 64 },
};

export const minSideOf = (kind: ThumbKind): number => REGION[kind].minSide;

/** A caixa dos pixels não transparentes, ou null se não houver nenhum. */
export function alphaBox(image: Rgba): Box | null {
  let x0 = image.width;
  let y0 = image.height;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x + 1 > x1) x1 = x + 1;
      if (y + 1 > y1) y1 = y + 1;
    }
  }
  return x1 === 0 ? null : { x0, y0, x1, y1 };
}

/** A caixa unida das camadas da peça; null se nenhuma tiver pixel nesse quadro (a opção mostra só o nome). */
export function regionBox(kind: ThumbKind, layers: { slot: string; image: Rgba }[]): Box | null {
  let box: Box | null = null;
  for (const layer of layers) {
    if (!REGION[kind].slots.includes(layer.slot)) continue;
    const own = alphaBox(layer.image);
    if (!own) continue;
    box = box ? { x0: Math.min(box.x0, own.x0), y0: Math.min(box.y0, own.y0), x1: Math.max(box.x1, own.x1), y1: Math.max(box.y1, own.y1) } : own;
  }
  return box;
}

/** Um quadrado centrado na caixa, com margem `pad` e lado `max(mínimo, largura + 2·pad, altura + 2·pad)`. Pode sair do quadro. */
export function squareCrop(box: Box, minSide: number, pad = 2): Box {
  const x0 = box.x0 - pad;
  const y0 = box.y0 - pad;
  const x1 = box.x1 + pad;
  const y1 = box.y1 + pad;
  const side = Math.max(minSide, x1 - x0, y1 - y0);
  const x = Math.round((x0 + x1) / 2 - side / 2);
  const y = Math.round((y0 + y1) / 2 - side / 2);
  return { x0: x, y0: y, x1: x + side, y1: y + side };
}

/** Recorta a caixa; o que sai da imagem vira transparente. */
export function cropRgba(image: Rgba, box: Box): Rgba {
  const width = box.x1 - box.x0;
  const height = box.y1 - box.y0;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = box.y0 + y;
    if (sy < 0 || sy >= image.height) continue;
    for (let x = 0; x < width; x++) {
      const sx = box.x0 + x;
      if (sx < 0 || sx >= image.width) continue;
      const from = (sy * image.width + sx) * 4;
      data.set(image.data.subarray(from, from + 4), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/**
 * A aparência da miniatura: a da pessoa com aquela peça. Sobrancelha e barba com o cabelo raspado ("short-01"), para o rosto
 * aparecer; nas duas e no penteado, sem chapéu. Nos opcionais (cardigã, suspensório, gravata), `value` é "com" ou null; "com" usa a cor atual, ou Charcoal.
 */
export function thumbVariant(look: Appearance, kind: Exclude<ThumbKind, "outfit">, value: string | null): Appearance {
  // `value` sai das listas do catálogo que a tela mostra (HAIR_STYLES, BROWS…): os casts só dizem isso ao TypeScript.
  type A = Appearance;
  switch (kind) {
    case "hair":
      return { ...look, hat: null, hair: { ...look.hair, style: (value ?? look.hair.style) as A["hair"]["style"] } };
    case "brows":
      return { ...look, hat: null, brows: value as A["brows"], hair: { ...look.hair, style: "short-01" } };
    case "beard":
      return { ...look, hat: null, beard: value as A["beard"], hair: { ...look.hair, style: "short-01" } };
    case "glasses":
      return { ...look, glasses: value === null ? null : { style: value as NonNullable<A["glasses"]>["style"], color: look.glasses?.color ?? "Steel" } };
    case "top":
    case "legs":
    case "feet":
      return withPiece(look, kind, value ?? look[kind].style);
    case "hat":
      return withHat(look, value);
    case "cardigan":
    case "suspenders":
    case "bowtie":
      return { ...look, [kind]: value === null ? null : (look[kind] ?? "Charcoal") };
  }
}

/** Um cache pequeno de miniaturas: passando do limite, a mais antiga sai. */
export class ThumbCache<T> {
  private readonly entries = new Map<string, T>();
  constructor(private readonly limit: number) {}

  get(key: string): T | undefined {
    return this.entries.get(key);
  }

  set(key: string, value: T): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
  }
}
