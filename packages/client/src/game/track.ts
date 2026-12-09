import type { Direction, Point } from "@workforces/protocol";

/** A velocidade de andar de todo mundo, em pixels por segundo (a mesma da cena). */
export const WALK_SPEED = 120;
/** Ao sair do parado, o boneco do outro espera juntar este tanto de caminho: a folga que absorve a rede variando. */
export const BUFFER_PX = 20;
/** …mas não espera mais que isto, para quem dá um passo só não ficar parado. */
export const MAX_WAIT_MS = 200;
/** Mais atrasado que isto, acelera (até 2×) para alcançar. */
export const CATCH_UP_PX = 40;
const MAX_CATCH_UP = 2;
/** Mais longe que isto não é andar (reconectou, voltou de outra aba): pula direto. */
export const SNAP_PX = 160;
/** Uma fila tão longa só acontece muito atrasado; o pulo já resolve, isto só limita a memória. */
const MAX_POINTS = 64;

export interface TrackFrame {
  x: number;
  y: number;
  /** Andou neste passo: a pose de andar vale enquanto o boneco se move na tela, não pela mensagem de "parou". */
  walking: boolean;
  /** Para onde andou neste passo (horizontal ganha, como em quem anda); null parado. */
  dir: Direction | null;
}

/**
 * O boneco de outro jogador na sua tela (#58). Segue o caminho das posições recebidas sempre na velocidade de andar, em vez de
 * encaixá-las pelo horário em que chegaram: a rede variando não vira engasgo nem corrida. Ao sair do parado espera juntar uma
 * folga, acelera só quando fica para trás e pula direto em saltos grandes.
 */
export class Track {
  private position: Point | null = null;
  private readonly path: Point[] = [];
  private walking = false;
  private waited = 0;

  /** Uma posição recebida. A primeira vale na hora. */
  push(x: number, y: number): void {
    const last = this.last();
    if (last && last.x === x && last.y === y) return;
    if (!this.position) {
      this.position = { x, y };
      return;
    }
    this.path.push({ x, y });
    if (this.path.length > MAX_POINTS) this.path.shift();
  }

  /** A última posição recebida: para onde o boneco vai. */
  last(): Point | null {
    return this.path.at(-1) ?? this.position;
  }

  /** Avança `dtMs`. `stillMoving`: o outro ainda está andando (sem o "parou", virão mais posições). */
  step(dtMs: number, stillMoving: boolean): TrackFrame | null {
    const position = this.position;
    if (!position) return null;
    const remaining = this.remaining();
    if (remaining === 0) return this.rest();
    if (remaining > SNAP_PX) {
      this.position = this.path.at(-1)!;
      this.path.length = 0;
      return this.rest();
    }
    if (!this.walking && stillMoving && remaining < BUFFER_PX && this.waited < MAX_WAIT_MS) {
      this.waited += dtMs;
      return { ...position, walking: false, dir: null };
    }
    this.walking = true;
    const speed = WALK_SPEED * (remaining > CATCH_UP_PX ? Math.min(MAX_CATCH_UP, remaining / CATCH_UP_PX) : 1);
    const from = { ...position };
    let budget = (speed * dtMs) / 1000;
    while (budget > 0 && this.path.length > 0) {
      const target = this.path[0]!;
      const distance = Math.hypot(target.x - position.x, target.y - position.y);
      if (distance <= budget) {
        position.x = target.x;
        position.y = target.y;
        this.path.shift();
        budget -= distance;
      } else {
        position.x += ((target.x - position.x) * budget) / distance;
        position.y += ((target.y - position.y) * budget) / distance;
        budget = 0;
      }
    }
    return { x: position.x, y: position.y, walking: true, dir: directionOf(position.x - from.x, position.y - from.y) };
  }

  private rest(): TrackFrame {
    this.walking = false;
    this.waited = 0;
    return { ...this.position!, walking: false, dir: null };
  }

  private remaining(): number {
    let total = 0;
    let from = this.position!;
    for (const point of this.path) {
      total += Math.hypot(point.x - from.x, point.y - from.y);
      from = point;
    }
    return total;
  }
}

function directionOf(dx: number, dy: number): Direction {
  if (dx !== 0) return dx < 0 ? "left" : "right";
  return dy < 0 ? "up" : "down";
}
