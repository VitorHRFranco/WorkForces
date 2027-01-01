import { inZone, type Focus, type OfficeMap, type PlayerInfo, type Point } from "@workforces/protocol";
import type Phaser from "phaser";
import type { OfficeState } from "../office/office-state";

const SIGN_BORDER = 0x1d2027;
export const FOCUS_SIGN_COLOR = 0x5b3a9e;
/** Entre o nome da pessoa e a plaquinha em cima dele. */
const GAP = 1;

/** As mesas com o dono em foco e nela (#177): ali, a plaquinha toma o lugar de "fechada". `at`: onde a pessoa está agora. */
export function focusAtDesks(state: Pick<OfficeState, "players" | "desks">, map: Pick<OfficeMap, "desks">, at: (player: PlayerInfo) => Point | null): Map<string, Focus> {
  const found = new Map<string, Focus>();
  for (const { id, zone } of map.desks) {
    const ownerId = state.desks.get(id)?.ownerId ?? null;
    const owner = ownerId === null ? undefined : state.players.get(ownerId);
    const point = owner?.focus && at(owner);
    if (owner?.focus && point && inZone(zone, point)) found.set(id, owner.focus);
  }
  return found;
}

/** Uma plaquinha do mapa ("fechada", "em foco até 15h10"): o texto num retângulo, com a base em `y`. */
export function signParts(scene: Phaser.Scene, y: number, label: string, color: number): { parts: Phaser.GameObjects.GameObject[]; width: number; height: number } {
  const text = scene.add.text(0, y, label, { fontFamily: "monospace", fontSize: "7px", color: "#ffffff", resolution: 4 }).setOrigin(0.5, 1);
  const width = Math.ceil(text.width) + 6;
  const height = Math.ceil(text.height) + 2;
  const left = Math.round(-width / 2);
  const top = Math.round(y - height + 1);
  const board = scene.add.graphics().fillStyle(color, 1).fillRect(left, top, width, height).lineStyle(1, SIGN_BORDER, 1).strokeRect(left, top, width, height);
  return { parts: [board, text], width, height };
}

/** A plaquinha em cima do nome de quem está em foco fora da própria mesa (#177). */
export class FocusTag {
  private label: string | null = null;
  private group: Phaser.GameObjects.Container | null = null;
  private height = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly depth: number,
  ) {}

  /** Escreve `label` em cima de (`x`, `top`), no tamanho do nome; null esconde. Devolve quanto ela sobe. */
  show(label: string | null, x: number, top: number, size: number): number {
    if (label !== this.label) {
      this.group?.destroy();
      this.group = null;
      this.label = label;
      if (label !== null) {
        const sign = signParts(this.scene, 0, label, FOCUS_SIGN_COLOR);
        this.height = sign.height;
        this.group = this.scene.add.container(0, 0, sign.parts).setDepth(this.depth);
      }
    }
    if (!this.group) return 0;
    this.group.setScale(size).setPosition(x, top - GAP * size);
    return (this.height + GAP) * size;
  }

  /** O que se lê nela; null sem plaquinha. */
  shown(): string | null {
    return this.label;
  }

  destroy(): void {
    this.group?.destroy();
    this.group = null;
    this.label = null;
  }
}
