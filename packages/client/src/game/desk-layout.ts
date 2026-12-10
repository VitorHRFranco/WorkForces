import type { AgentInfo, DeskInfo, OfficeMap, Point } from "@workforces/protocol";
import { compareAgents } from "../office/office-state";
import { t } from "../i18n";

export interface RobotSpot {
  agent: AgentInfo;
  at: Point;
}

export interface DeskView {
  deskId: string;
  ownerName: string | null;
  /** Mesa fechada (spec 8): mostra a placa "fechada". */
  closed: boolean;
  /** Onde fica a plaquinha com o nome do dono (logo acima da zona). */
  plate: Point;
  robots: RobotSpot[];
  /** Agentes que não couberam nas posições da mesa. */
  extra: number;
  /** Onde fica o selo "+N". */
  extraAt: Point;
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
      plate: { x: desk.zone.x + desk.zone.width / 2, y: desk.zone.y - 2 },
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

/**
 * Visual do robô conforme o estado do agente (spec 8: "dono fora" e "reconectando" esmaecidos). `attention`: o agente
 * terminou ou espera o dono (#72), e o robô ganha um "!" (só na tela do dono: só ele sabe do aviso).
 */
export function robotLook(agent: AgentInfo, attention = false): { alpha: number; dot: number; note: string | null; alert: boolean } {
  if (!agent.connected) return { alpha: 0.5, dot: YELLOW, note: t("map.reconnecting"), alert: attention };
  const dot = agent.status === "working" ? GREEN : GRAY;
  return agent.ownerAway ? { alpha: 0.5, dot, note: t("panel.ownerAway"), alert: attention } : { alpha: 1, dot, note: null, alert: attention };
}
