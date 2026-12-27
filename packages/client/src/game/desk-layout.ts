import { ROBOT_ACCESSORIES, ROBOT_COLORS, parseDeskStyle, parseRobotStyle, propDef, type AgentAttention, type AgentInfo, type DeskInfo, type OfficeMap, type Point, type RobotStyle } from "@workforces/protocol";
import { compareAgents } from "../office/office-state";
import { t } from "../i18n";
import { deskPropOf, deskSprites } from "./desk-style-view";

export interface RobotSpot {
  agent: AgentInfo;
  at: Point;
}

export interface DeskView {
  deskId: string;
  ownerName: string | null;
  /** Mesa fechada (spec 8): mostra a placa "fechada". */
  closed: boolean;
  /** Estilo dos robôs do dono (#75), conferido; null para o padrão (clássico sem acessório). */
  robotStyle: RobotStyle | null;
  /** Onde fica a plaquinha com o nome do dono (logo acima da zona). */
  plate: Point;
  robots: RobotSpot[];
  /** Agentes que não couberam nas posições da mesa. */
  extra: number;
  /** Onde fica o selo "+N". */
  extraAt: Point;
}

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A caixa, subida só o bastante para não cobrir nenhuma das outras. */
export function liftClear(box: Box, others: readonly Box[]): Box {
  let now = box;
  for (;;) {
    const hit = others.find((other) => now.left < other.right && other.left < now.right && now.top < other.bottom && other.top < now.bottom);
    if (!hit) return now;
    now = { ...now, top: hit.top - (now.bottom - now.top), bottom: hit.top };
  }
}

/** O nome do dono (7 px, com o contorno) e uma folga. */
const PLATE_HEIGHT = 12;

/**
 * O que fica acima do ponto da plaquinha: o nome e, na mesa fechada, a placa "fechada" em cima dele (embaixo ela cobriria o que
 * está na mesa, #156). `sign` é a base da placa e `top` é o alto da pilha, onde o recado começa.
 */
export function plateStack(signHeight: number | null): { sign: number; top: number } {
  return { sign: -PLATE_HEIGHT, top: -PLATE_HEIGHT - (signHeight ?? 0) };
}

/** Onde fica o nome na mesa: acima dela, à direita do meio. Um enfeite mais alto que o de costume leva o nome para cima dele (#156). */
function plateOf(map: OfficeMap, desk: OfficeMap["desks"][number], style: unknown): Point {
  const plate = { x: desk.zone.x + desk.zone.width / 2, y: desk.zone.y - 2 };
  const prop = deskPropOf(map, desk.id);
  if (!prop) return plate;
  // A planta, à esquerda, não fica embaixo do nome.
  const tops = deskSprites(parseDeskStyle(style), prop.sprite)
    .things.filter(({ offset }) => offset.x > 0)
    .map(({ sprite, offset }) => prop.y + offset.y - (propDef(sprite)?.h ?? 0));
  return { x: plate.x, y: Math.min(plate.y, ...tops) };
}

/** Onde cada robô aparece (spec 8): nas posições da mesa do dono, na ordem do rótulo; o resto vira "+N". */
export function layoutDesks(map: OfficeMap, desks: ReadonlyMap<string, DeskInfo>, agents: Iterable<AgentInfo>): DeskView[] {
  const byOwner = new Map<number, AgentInfo[]>();
  for (const agent of agents) {
    const list = byOwner.get(agent.ownerId) ?? [];
    list.push(agent);
    byOwner.set(agent.ownerId, list);
  }
  return map.desks.map((desk) => {
    const info = desks.get(desk.id);
    const ownerId = info?.ownerId ?? null;
    const mine = ownerId === null ? [] : [...(byOwner.get(ownerId) ?? [])].sort(compareAgents);
    const shown = mine.slice(0, desk.slots.length);
    const lastSlot = desk.slots[shown.length - 1];
    return {
      deskId: desk.id,
      ownerName: info?.ownerName ?? null,
      closed: info?.closed ?? false,
      robotStyle: parseRobotStyle(info?.robotStyle),
      plate: plateOf(map, desk, info?.style),
      robots: shown.map((agent, i) => ({ agent, at: desk.slots[i]! })),
      extra: mine.length - shown.length,
      // Ao lado do último robô (24 × 28, com os pés no slot).
      extraAt: lastSlot ? { x: lastSlot.x + 20, y: lastSlot.y - 4 } : { x: desk.zone.x + desk.zone.width / 2, y: desk.zone.y + desk.zone.height / 2 },
    };
  });
}

const GREEN = 0x38d973;
const GRAY = 0x9aa3b2;
const YELLOW = 0xf4b41b;

/** A chave da textura do robô para a cor escolhida (#75); cor desconhecida ou ausente cai no clássico. */
export function robotTextureKey(color: string | null | undefined): string {
  return typeof color === "string" && (ROBOT_COLORS as readonly string[]).includes(color) ? `robot-${color}` : "robot-classic";
}

/** A chave da textura do acessório do robô (#75); `none`, ausente ou desconhecido dá null. */
export function robotAccessoryKey(accessory: string | null | undefined): string | null {
  return typeof accessory === "string" && accessory !== "none" && (ROBOT_ACCESSORIES as readonly string[]).includes(accessory) ? `robot-acc-${accessory}` : null;
}

/**
 * Visual do robô conforme o estado do agente (spec 8: "dono ausente" e "reconectando" esmaecidos) e o estilo do dono (#75).
 * `attention`: o agente terminou ou espera o dono (#72), e o robô ganha um "!" e o motivo escrito (só na tela do dono: só ele sabe do aviso).
 */
export function robotLook(
  agent: AgentInfo,
  attention: AgentAttention = null,
  style?: unknown,
): { alpha: number; accessoryAlpha: number; dot: number; note: string | null; alert: boolean; texture: string; accessory: string | null } {
  const parsed = parseRobotStyle(style);
  const texture = robotTextureKey(parsed?.color);
  const accessory = robotAccessoryKey(parsed?.accessory);
  if (!agent.connected) return { alpha: 0.5, accessoryAlpha: 0.5, dot: YELLOW, note: t("map.reconnecting"), alert: attention !== null, texture, accessory };
  const dot = agent.status === "working" ? GREEN : GRAY;
  const alpha = agent.ownerAway ? 0.5 : 1;
  return { alpha, accessoryAlpha: alpha, dot, note: attention !== null ? t(attention === "waiting" ? "map.waiting" : "map.done") : agent.ownerAway ? t("panel.ownerAway") : null, alert: attention !== null, texture, accessory };
}
