import { OFFICE_FLOORS, PLAN_DESKS, floorToLay, lookFloor, type OfficeDesign, type OfficeFloor } from "@workforces/protocol";

/** O piso que aparece com esta escolha: o da pessoa ou, sem um, o do visual. Null: uma cor em cada sala (Salas do Acolhedor). */
export function shownFloor({ plan, look, floor }: OfficeDesign): OfficeFloor | null {
  return floor ?? lookFloor(plan, look);
}

/** Os pisos a oferecer. Onde o visual não começa com um da lista, o dele também é uma opção: sem ela não haveria como voltar. */
export function floorChoices({ plan, look }: OfficeDesign): (OfficeFloor | null)[] {
  return lookFloor(plan, look) === null ? [null, ...OFFICE_FLOORS] : [...OFFICE_FLOORS];
}

/** A planta tem menos mesas que a de agora: quantas, e a partir de qual número as pessoas mudam de lugar. */
export function fewerDesks(design: OfficeDesign, now: OfficeDesign | null): { desks: number; now: number; from: number } | null {
  if (now === null || PLAN_DESKS[design.plan] >= PLAN_DESKS[now.plan]) return null;
  return { desks: PLAN_DESKS[design.plan], now: PLAN_DESKS[now.plan], from: PLAN_DESKS[design.plan] + 1 };
}

/** Num grupo de opções, a seta leva à seguinte ou à anterior, dando a volta; null para as outras teclas. */
export function nextChoice(key: string, at: number, count: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (at + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (at + count - 1) % count;
  return null;
}

/** As imagens da prévia: a planta, com a área das mesas transparente, e o piso por baixo (`tiled`: um pedaço que se repete). */
export function previewArt(design: OfficeDesign): { image: string; floor: string; tiled: boolean } {
  const { plan, look } = design;
  const image = `/plans/${plan}-${look}.png`;
  // O piso do Acolhedor é um desenho próprio da planta, e não um da lista.
  if (look === "cozy" && floorToLay(design) === null) return { image, floor: `/plans/${plan}-cozy-floor.png`, tiled: false };
  return { image, floor: `/plans/floor-${shownFloor(design)}.png`, tiled: true };
}
