import { z } from "zod";

/** As plantas prontas do escritório (#126). Cada uma, em cada visual, é um mapa de `assets/map/` (tools/art/plans.py). */
export const OFFICE_PLANS = ["classic", "compact", "open", "rooms"] as const;
export type OfficePlan = (typeof OFFICE_PLANS)[number];

/** O visual: paredes, portas, móveis e enfeites. As mesas e as salas não saem do lugar. */
export const OFFICE_LOOKS = ["corporate", "studio", "cozy"] as const;
export type OfficeLook = (typeof OFFICE_LOOKS)[number];

/** Os pisos da área das mesas. */
export const OFFICE_FLOORS = ["carpet-gray", "carpet-blue", "concrete", "porcelain", "wood"] as const;
export type OfficeFloor = (typeof OFFICE_FLOORS)[number];

export const OfficeDesign = z.object({
  plan: z.enum(OFFICE_PLANS),
  look: z.enum(OFFICE_LOOKS),
  /** null: o piso com que o visual começa. */
  floor: z.enum(OFFICE_FLOORS).nullable(),
});
export type OfficeDesign = z.infer<typeof OfficeDesign>;

/** O escritório de antes das plantas: um que não diz o que usa fica exatamente como era. */
export const TODAY_DESIGN: OfficeDesign = { plan: "classic", look: "cozy", floor: null };
/** Como começa um escritório novo. */
export const NEW_DESIGN: OfficeDesign = { plan: "classic", look: "corporate", floor: null };

export const PLAN_DESKS: Record<OfficePlan, number> = { classic: 8, compact: 4, open: 12, rooms: 10 };
/** O tamanho de cada planta, em blocos do mapa. */
export const PLAN_SIZE: Record<OfficePlan, { cols: number; rows: number }> = {
  classic: { cols: 34, rows: 15 },
  compact: { cols: 22, rows: 15 },
  open: { cols: 34, rows: 21 },
  rooms: { cols: 37, rows: 22 },
};

/** O arquivo do mapa. A Clássica no Acolhedor é o mapa de sempre, com o mesmo nome. */
export function designFile({ plan, look }: OfficeDesign): string {
  return plan === "classic" && look === "cozy" ? "office.tmj" : `${plan}-${look}.tmj`;
}

/** O piso da lista com que o visual começa; null nas Salas do Acolhedor, em que cada sala tem uma cor. */
export function lookFloor(plan: OfficePlan, look: OfficeLook): OfficeFloor | null {
  if (look === "corporate") return "carpet-gray";
  if (look === "studio") return "concrete";
  return plan === "rooms" ? null : "wood";
}

/** O piso a trocar no mapa; null quando é o que ele já tem. */
export function floorToLay({ plan, look, floor }: OfficeDesign): OfficeFloor | null {
  return floor === lookFloor(plan, look) ? null : floor;
}

/** Dão o mesmo mapa? O piso com que o visual já começa, escolhido à mão, não muda nada. */
export function sameDesign(a: OfficeDesign, b: OfficeDesign): boolean {
  return designFile(a) === designFile(b) && floorToLay(a) === floorToLay(b);
}

/** Cada piso é um arranjo de blocos seguidos de 2 colunas por 6 linhas (tools/art/looks.py). */
export const FLOOR_COLS = 2;
export const FLOOR_ROWS = 6;

const MainArea = z.array(z.tuple([z.number().int().min(0), z.number().int().min(0), z.number().int().min(1), z.number().int().min(1)]));
const FloorBlocks = z.record(z.string(), z.number().int().min(1));
const PlanMap = z.looseObject({
  width: z.number().int(),
  properties: z.array(z.looseObject({ name: z.string(), value: z.unknown() })),
  layers: z.array(z.looseObject({ name: z.string(), data: z.array(z.number().int()).optional() })),
});

/** Uma propriedade do mapa guardada como JSON; null se faltar ou não servir. */
function readProperty<T>(properties: { name: string; value?: unknown }[], name: string, shape: z.ZodType<T>): T | null {
  const text = properties.find((property) => property.name === name)?.value;
  if (typeof text !== "string") return null;
  try {
    return shape.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

/**
 * O mapa com o piso escolhido na área das mesas (a propriedade `mainArea`, em retângulos de blocos). Um mapa próprio, sem ela, volta
 * como veio.
 */
export function withFloor(json: unknown, floor: OfficeFloor | null): unknown {
  if (floor === null) return json;
  const map = PlanMap.safeParse(json);
  if (!map.success) return json;
  const area = readProperty(map.data.properties, "mainArea", MainArea);
  const first = readProperty(map.data.properties, "floors", FloorBlocks)?.[floor];
  if (!area || first === undefined) return json;
  const cols = map.data.width;
  const layers = map.data.layers.map((layer) => {
    if (layer.name !== "floor" || !layer.data) return layer;
    const data = [...layer.data];
    for (const [left, top, width, height] of area) {
      for (let y = top; y < top + height; y++) {
        for (let x = left; x < left + width; x++) {
          if (data[y * cols + x]) data[y * cols + x] = first + (y % FLOOR_ROWS) * FLOOR_COLS + (x % FLOOR_COLS);
        }
      }
    }
    return { ...layer, data };
  });
  return { ...(json as object), layers };
}

/**
 * A marca do mapa: igual para o mesmo conteúdo, no servidor e na página (FNV-1a do JSON sem espaços). A página que voltou a se
 * conectar compara a dela com a do servidor, e recarrega se a planta mudou.
 */
export function mapMark(json: unknown): string {
  const text = JSON.stringify(json);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}
