import {
  BEARDS,
  BROWS,
  CLOTHING_COLORS,
  EYE_COLORS,
  FEET,
  FESTIVE,
  GLASSES,
  HAIR_COLORS,
  HAIR_STYLES,
  HATS,
  LEGS,
  METALS,
  RAMPS,
  SKINS,
  TOPS,
  CATALOG_VERSION,
  type Appearance,
  CATALOGS,
  type MessageKey,
  isSkirt,
} from "@workforces/protocol";
import type { Family } from "../game/compose";
import { t } from "../i18n";

type Body = Appearance["body"];
type HairStyle = Appearance["hair"]["style"];
type Hat = NonNullable<Appearance["hat"]>;
/** As peças com modelo e cor que todo personagem veste. */
export type ClothesSlot = "top" | "legs" | "feet";

export const bodyLabel = (body: Body): string => t(`cz.body.${body}`);

/** O nome de cada peça na tela, no idioma de agora (as chaves `piece.<id>` do catálogo). */
export function pieceLabel(id: string): string {
  const key = `piece.${id}` as MessageKey;
  return key in CATALOGS.en ? t(key) : id;
}

/** O nome de uma cor de olhos pronta, no idioma de agora. */
export const eyeLabel = (name: string): string => t(`eye.${name}` as MessageKey);

/** Troca o corpo. No Feminino, a barba sai; no Masculino, a saia vira calça na mesma cor (cada uma só existe no outro). */
export function withBody(appearance: Appearance, body: Body): Appearance {
  if (body === "feminine") return { ...appearance, body, beard: null };
  return { ...appearance, body, legs: isSkirt(appearance.legs.style) ? { ...appearance.legs, style: "pants-03" } : appearance.legs };
}

export type HairGroup = "short" | "medium" | "long" | "tied";

/** Os penteados por comprimento, como a tela os mostra. O id não diz tudo: os Twists são curtos, e o coque e as tranças nagô, presos. */
export const HAIR_GROUPS: Record<HairGroup, readonly HairStyle[]> = {
  short: ["short-01", "short-02", "short-03", "short-04", "short-05", "short-06", "short-07", "short-08", "medium-09", "medium-10", "short-09", "short-10", "short-11", "short-12"],
  medium: ["medium-01", "medium-02", "medium-03", "medium-06", "medium-07", "medium-08", "medium-11", "medium-12"],
  long: ["long-01", "long-02", "long-03", "long-04", "long-05", "long-06", "long-07"],
  tied: ["medium-04", "medium-05", "tied-01", "tied-02", "tied-03", "tied-04", "tied-05"],
};

export function hairGroupOf(style: HairStyle): HairGroup {
  return (Object.keys(HAIR_GROUPS) as HairGroup[]).find((group) => HAIR_GROUPS[group].includes(style)) ?? "short";
}

/** Peça da parte "Festivos" da categoria dela (#129). */
export const isFestive = (id: string): boolean => (FESTIVE as readonly string[]).includes(id);
export const festive = <T extends string>(list: readonly T[]): T[] => list.filter(isFestive);
export const plain = <T extends string>(list: readonly T[]): T[] => list.filter((id) => !isFestive(id));

/** As peças de baixo de um corpo: saia só no Feminino. */
export const legsFor = (body: Body): readonly Appearance["legs"]["style"][] => (body === "feminine" ? LEGS : LEGS.filter((id) => !isSkirt(id)));

/** O vermelho do Papai Noel: entre as cores prontas não há um assim. */
export const SANTA_RED = "#980a16";

/** A cor com que cada peça festiva entra; depois dá para trocar. A barba do Papai Noel é sempre branca. */
export const FESTIVE_COLORS: Readonly<Record<string, string>> = {
  "santa-coat": SANTA_RED,
  "christmas-sweater": SANTA_RED,
  "skeleton-top": "Black",
  "pumpkin-sweater": "Orange",
  "skeleton-pants": "Black",
  "patched-pants": "Denim",
  "junina-skirt": SANTA_RED,
  "santa-hat": SANTA_RED,
  "elf-hat": "Green",
  "reindeer": "Red",
  "witch-hat": "Purple",
  "cat-ears": "Black",
  "straw-hat": "Red",
};

/** Um modelo no lugar do outro: o festivo entra na cor dele, e o comum, na cor de agora. O que já está vestido fica como está. */
export function withPiece(look: Appearance, slot: ClothesSlot, style: string): Appearance {
  const worn = look[slot];
  if (worn.style === style) return look;
  return { ...look, [slot]: { style, color: FESTIVE_COLORS[style] ?? worn.color } };
}

/** O mesmo, para o chapéu; null tira. */
export function withHat(look: Appearance, style: string | null): Appearance {
  if (style === null) return { ...look, hat: null };
  if (look.hat?.style === style) return look;
  return { ...look, hat: { style: style as Hat["style"], color: FESTIVE_COLORS[style] ?? look.hat?.color ?? "Navy" } };
}

const pick = <T>(list: readonly T[], random: () => number): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
const chance = (probability: number, random: () => number): boolean => random() < probability;

/** Uma aparência sorteada, sempre válida: cores prontas, barba só no Masculino, saia só no Feminino, opcionais de vez em quando e nada festivo. */
export function randomAppearance(random: () => number = Math.random): Appearance {
  const body = pick(["feminine", "masculine"] as const, random);
  const clothing = () => pick(CLOTHING_COLORS, random);
  return {
    v: CATALOG_VERSION,
    body,
    skin: pick(SKINS, random),
    eyes: pick(EYE_COLORS, random),
    hair: { style: pick(HAIR_STYLES, random), color: pick(HAIR_COLORS, random) },
    brows: pick(BROWS, random),
    beard: body === "masculine" && chance(0.4, random) ? pick(plain(BEARDS), random) : null,
    top: { style: pick(plain(TOPS), random), color: clothing() },
    cardigan: chance(0.25, random) ? clothing() : null,
    suspenders: chance(0.25, random) ? clothing() : null,
    legs: { style: pick(plain(legsFor(body)), random), color: clothing() },
    feet: { style: pick(FEET, random), color: clothing() },
    glasses: chance(0.25, random) ? { style: pick(GLASSES, random), color: pick(METALS, random) } : null,
    bowtie: chance(0.25, random) ? clothing() : null,
    hat: chance(0.2, random) ? { style: pick(plain(HATS), random), color: clothing() } : null,
  };
}

/** As cores prontas da família, com o tom do meio da rampa como amostra. */
export function swatches(family: Family): readonly { name: string; hex: string }[] {
  const named = RAMPS[family].named as Record<string, readonly string[]>;
  return Object.entries(named).map(([name, ramp]) => ({ name, hex: ramp[Math.floor(ramp.length / 2)]! }));
}

/** `round` do Python (metade vai para o par), para a ordem bater com a da prancha (personalizar.py, função `chave`). */
const roundHalfEven = (value: number): number => {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
};

/** RGB → (matiz, luminosidade, saturação), como o `colorsys.rgb_to_hls` do Python. */
function rgbToHls(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, l, 0];
  const s = l <= 0.5 ? (max - min) / (max + min) : (max - min) / (2 - max - min);
  const rc = (max - r) / (max - min);
  const gc = (max - g) / (max - min);
  const bc = (max - b) / (max - min);
  const h = r === max ? bc - gc : g === max ? 2 + rc - bc : 4 + gc - rc;
  return [(((h / 6) % 1) + 1) % 1, l, s];
}

/**
 * As amostras em ordem de tom (spec 10). Roupa e cabelo: as neutras (saturação < 0,18) da mais escura para a mais clara, depois
 * a roda de cores em 12 faixas, cada faixa da mais escura para a mais clara. Pele: da mais clara para a mais escura. Metal e olhos: o catálogo.
 */
export function sortedSwatches(family: Family): readonly { name: string; hex: string }[] {
  const list = [...swatches(family)];
  if (family === "metal" || family === "eyes") return list;
  const sum = (hex: string) => [1, 3, 5].reduce((total, i) => total + parseInt(hex.slice(i, i + 2), 16), 0);
  if (family === "skin") return list.sort((a, b) => sum(b.hex) - sum(a.hex));
  const key = (hex: string): [number, number, number] => {
    const [h, l, s] = rgbToHls(hex);
    return s < 0.18 ? [0, 0, l] : [1, roundHalfEven(h * 12) % 12, l];
  };
  return list.sort((a, b) => {
    const [ka, kb] = [key(a.hex), key(b.hex)];
    return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
  });
}
