import type { Point } from "@workforces/protocol";

/** Chegou a um ponto da rota quando está a até 3 px dele. */
export const ARRIVE_PX = 3;
/** Sem andar `STUCK_PX` em `STUCK_MS`, a caminhada desiste (alguém ou algo está no caminho). */
export const STUCK_MS = 600;
export const STUCK_PX = 2;

const STOPPED: Point = { x: 0, y: 0 };

/**
 * Um passo da caminhada automática: tira do começo da rota os pontos já alcançados (a até `ARRIVE_PX`) e devolve a
 * velocidade rumo ao próximo. `done` quando a rota acabou (aí a velocidade é zero). Não muda a rota recebida.
 */
export function routeStep(route: readonly Point[], at: Point, speed: number): { velocity: Point; route: Point[]; done: boolean } {
  let next = 0;
  while (next < route.length && Math.hypot(route[next]!.x - at.x, route[next]!.y - at.y) <= ARRIVE_PX) next++;
  const rest = route.slice(next);
  const target = rest[0];
  if (!target) return { velocity: { ...STOPPED }, route: [], done: true };
  const dx = target.x - at.x;
  const dy = target.y - at.y;
  const length = Math.hypot(dx, dy);
  return { velocity: { x: (dx / length) * speed, y: (dy / length) * speed }, route: rest, done: false };
}

/** A caminhada em curso: o que falta da rota e o último ponto em que ela andou (null antes do primeiro passo). */
export interface AutoWalk {
  route: Point[];
  progress: { at: Point; time: number } | null;
}

/**
 * O `update` da caminhada, puro: uma tecla de direção do jogo cancela na hora (com o teclado do jogo desligado, no chat
 * ou num modal, `keysMoving` é sempre false e a caminhada segue); sem andar `STUCK_PX` em `STUCK_MS` também cancela;
 * ao chegar, termina. `walk` null = acabou (a velocidade é zero). Não muda a caminhada recebida.
 */
export function walkTick(walk: AutoWalk, keysMoving: boolean, at: Point, time: number, speed: number): { walk: AutoWalk | null; velocity: Point } {
  if (keysMoving) return { walk: null, velocity: { ...STOPPED } };
  let progress = walk.progress;
  if (progress === null || Math.hypot(at.x - progress.at.x, at.y - progress.at.y) >= STUCK_PX) {
    progress = { at: { x: at.x, y: at.y }, time };
  } else if (time - progress.time >= STUCK_MS) {
    return { walk: null, velocity: { ...STOPPED } };
  }
  const step = routeStep(walk.route, at, speed);
  if (step.done) return { walk: null, velocity: step.velocity };
  return { walk: { route: step.route, progress }, velocity: step.velocity };
}

const WALK_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"]);

/**
 * A tecla (pelo `code`) é de andar e interrompe a caminhada automática na hora em que é apertada. Pelo evento, e não só
 * pela tecla segurada no quadro: um toque rápido entre dois quadros (jogo lento) passava sem ser visto.
 */
export function stopsWalk(code: string): boolean {
  return WALK_KEYS.has(code);
}

/**
 * Um pedido feito antes de a cena ficar pronta (#67): clicar num nome logo ao abrir o escritório. Guarda só o último;
 * `ready()` devolve ele uma vez, para a cena executar no fim do `create`. Pronta, `offer` diz para executar na hora.
 */
export class UntilReady<T> {
  private pending: T | null = null;
  private isReady = false;

  /** true: execute agora; false: guardado para quando a cena ficar pronta. */
  offer(value: T): boolean {
    if (this.isReady) return true;
    this.pending = value;
    return false;
  }

  ready(): T | null {
    this.isReady = true;
    const value = this.pending;
    this.pending = null;
    return value;
  }
}
