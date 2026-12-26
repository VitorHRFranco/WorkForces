import type { MessageKey } from "./i18n/index.js";

/** As abas das peças de decorar (#127), na ordem da tela. */
export const DECOR_CATEGORIES = ["plant", "seat", "table", "office", "pantry", "wall", "rug"] as const;
export type DecorCategory = (typeof DECOR_CATEGORIES)[number];

/** Uma opção de uma peça. Sem `swatch`, a tela mostra o próprio desenho no lugar da cor. */
export interface DecorVariant {
  color: string;
  sprite: string;
  swatch?: string;
}

/** Uma peça: as viradas dela (a primeira é a que se pega) e, em cada uma, as cores. */
export interface DecorItem {
  id: DecorItemId;
  category: DecorCategory;
  turns: readonly (readonly DecorVariant[])[];
}

const SOFA = { white: "#dfe3e6", orange: "#d9824a", green: "#4f9a55", blue: "#4a90c4", navy: "#3d4f73", leather: "#6b4a35" };
const FABRIC = { amber: "#e8a93c", red: "#c84a44", blue: "#4a90c4", green: "#4f9a55", brown: "#7a4e36", black: "#3a3b4a", gray: "#8b939e", white: "#e6e6de" };
const TOP = { white: "#eef0ee", wood: "#b98a5c" };
const WOOD = { light: "#d9b27c", wood: "#b98a5c", brown: "#7a4e36", oak: "#a0683c", olive: "#8a7a4a", white: "#e6e6de", black: "#3a3b4a" };
const BIN = { gray: "#8b939e", black: "#3a3b4a", blue: "#4a90c4", white: "#e6e6de", green: "#4f9a55", purple: "#8a5aa8" };
const FRAME = { light: "#a3abb2", dark: "#343541" };
const PLAIN_RUG = { navy: "#3d4f73", gray: "#7c858f", rust: "#a0583c", green: "#4f7f62" };
const DIAMOND_RUG = { blue: "#4a90c4", green: "#4f9a55", mustard: "#c9a13c", amber: "#d9824a", purple: "#8a5aa8", black: "#3a3b4a", gray: "#8b939e", white: "#e6e6de" };
const VINE_RUG = { blue: "#4a6fa0", rose: "#b85a78" };

/** Os desenhos que vieram com as plantas têm nomes de antes: um nome já gravado num escritório nunca muda. */
const NAMED: Readonly<Record<string, string>> = {
  "sofa-green": "sofa",
  "armchair-green-back": "armchair-back",
  "armchair-black-back": "armchair-navy",
  "armchair-brown-back": "armchair-leather",
  "bin-gray": "bin",
};

/** As cores de uma virada: o nome do desenho é `<peça>-<cor><fim>`. */
const colors = (prefix: string, swatches: Readonly<Record<string, string>>, end = ""): DecorVariant[] =>
  Object.entries(swatches).map(([color, swatch]) => {
    const name = `${prefix}-${color}${end}`;
    return { color, sprite: NAMED[name] ?? name, swatch };
  });

/** Opções que a cor não explica: a tela mostra o desenho de cada uma. */
const looks = (...sprites: string[]): DecorVariant[] => sprites.map((sprite) => ({ color: sprite, sprite }));

const WINDOWS = ["steel", "black"].flatMap((frame) => [60, 92, 124].flatMap((width) => [1, 2].map((view) => `window-${frame}-${width}-${view}`)));

const items = {
  tree: ["plant", [looks("tree-white", "tree-dark", "plant-tree")]],
  fern: ["plant", [looks("fern-white", "fern-dark", "plant-fern")]],
  flowers: ["plant", [looks("deco-flowers", "deco-bromeliad")]],
  planter: ["plant", [looks("planter-fern", "planter-flowers")]],

  sofa: ["seat", ["", "-right", "-back", "-left"].map((side) => colors("sofa", SOFA, side))],
  armchair: ["seat", ["-front", "-right", "-back", "-left"].map((side) => colors("armchair", FABRIC, side))],
  "office-chair": ["seat", ["front", "right", "back", "left"].map((side) => [{ color: "black", sprite: `office-chair-${side}` }])],
  ottoman: ["seat", [colors("ottoman", FABRIC)]],
  beanbag: ["seat", [colors("beanbag", FABRIC)]],
  stool: ["seat", [colors("stool", FABRIC)]],

  "coffee-table": ["table", [looks("low-table-white", "coffee-table")]],
  "round-table": ["table", [colors("round-table", TOP)]],
  "high-table": ["table", [colors("high-table", TOP)]],
  "end-table": ["table", [colors("end-table", WOOD)]],
  pingpong: ["table", [looks("pingpong")]],
  foosball: ["table", [looks("foosball")]],

  reception: ["office", [looks("reception-white", "reception-wood")]],
  filing: ["office", [looks("filing-2", "filing-2-dark", "filing-3")]],
  bookcase: ["office", [looks("bookcase")]],
  rack: ["office", [looks("rack")]],
  locker: ["office", [looks("locker-blue", "locker-color")]],
  copier: ["office", [looks("copier")]],
  flipchart: ["office", [looks("flipchart")]],
  cubicle: ["office", [looks("cubicle-back", "cubicle-half"), looks("cubicle-side")]],
  "glass-divider": ["office", [colors("glass-divider", FRAME), colors("glass-divider", FRAME, "-side")]],
  lamp: ["office", [looks("floor-lamp", "lamp-tall", "lamp-arc", "lamp-wood", "lamp-blue", "lamp-paper")]],
  box: ["office", [looks("box")]],
  bin: ["office", [colors("bin", BIN)]],

  counter: ["pantry", [looks("kitchen-white", "kitchen-dark")]],
  fridge: ["pantry", [looks("fridge")]],
  vending: ["pantry", [looks("vending", "vending-navy")]],
  water: ["pantry", [looks("water-cooler")]],

  window: ["wall", [looks(...WINDOWS)]],
  sign: ["wall", [looks("sign-dark", "sign-light")]],
  dashboard: ["wall", [looks("dashboard")]],
  kanban: ["wall", [looks("kanban")]],
  "notes-board": ["wall", [looks("whiteboard")]],
  "cork-board": ["wall", [looks("cork-board")]],
  landscape: ["wall", [looks("landscape-waterfall", "landscape-wave", "landscape-harbor", "landscape-beach", "landscape-night", "landscape-desert", "landscape-hills")]],
  still: ["wall", [looks("still-almond", "still-vase", "still-roses", "still-table")]],
  abstract: ["wall", [looks("painting-a", "painting-b")]],
  poster: ["wall", [looks("poster-a", "poster-b")]],
  flag: ["wall", [looks("flag-rainbow", "flag-progress", "flag-bi", "flag-ace", "flag-trans", "flag-nonbinary")]],
  mirror: ["wall", [looks("mirror-wide", "mirror-round")]],
  "green-wall": ["wall", [looks("green-wall", "green-wall-small")]],
  clock: ["wall", [looks("clock")]],
  "world-clocks": ["wall", [looks("world-clocks")]],
  "exit-sign": ["wall", [looks("exit-sign")]],
  extinguisher: ["wall", [looks("extinguisher")]],

  "rug-plain": ["rug", [colors("rug-plain", PLAIN_RUG), colors("rug-plain", PLAIN_RUG, "-tall")]],
  "rug-diamond": ["rug", [colors("rug-diamond", DIAMOND_RUG)]],
  "rug-vine": ["rug", [colors("rug-vine", VINE_RUG)]],
} as const satisfies Record<string, readonly [DecorCategory, readonly (readonly DecorVariant[])[]]>;

export type DecorItemId = keyof typeof items;

/** Todas as peças, na ordem da tela. */
export const DECOR_ITEMS: readonly DecorItem[] = (Object.keys(items) as DecorItemId[]).map((id) => ({ id, category: items[id][0], turns: items[id][1] }));

/** Onde um desenho está no catálogo. */
export interface DecorPlace {
  item: DecorItem;
  turn: number;
  color: string;
}

const PLACES = new Map<string, DecorPlace>(DECOR_ITEMS.flatMap((item) => item.turns.flatMap((variants, turn) => variants.map(({ sprite, color }) => [sprite, { item, turn, color }] as const))));

/** A peça que tem este desenho; null para o que é da planta (mesas, cadeiras delas, TV) e para um nome desconhecido. */
export function itemOf(sprite: string): DecorPlace | null {
  return PLACES.get(sprite) ?? null;
}

/** O desenho da virada seguinte, na mesma cor quando ela existe lá; null se a peça não gira. */
export function turned(sprite: string): string | null {
  const place = itemOf(sprite);
  if (!place || place.item.turns.length < 2) return null;
  const next = place.item.turns[(place.turn + 1) % place.item.turns.length]!;
  return (next.find(({ color }) => color === place.color) ?? next[0]!).sprite;
}

/** O mesmo lado da peça noutra cor. */
export function recolored(sprite: string, color: string): string | null {
  const place = itemOf(sprite);
  return place?.item.turns[place.turn]!.find((variant) => variant.color === color)?.sprite ?? null;
}

export const itemKey = (id: DecorItemId): MessageKey => `decor.item.${id}`;
export const categoryKey = (category: DecorCategory): MessageKey => `decor.category.${category}`;
