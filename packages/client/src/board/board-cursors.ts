import { BOARD_SIZE, type BoardCursorPoint, type NoteColor } from "@workforces/protocol";

/** No máximo 10 posições por segundo, e só enquanto o ponteiro se mexe; a tela de quem vê suaviza o caminho. */
export const CURSOR_SEND_MS = 100;

/** Cores dos cursores, longe das da caneta e com contraste para o nome em branco. */
export const CURSOR_COLORS = ["#7b3fe4", "#b0297a", "#0f7480", "#a8480f", "#3f51b5", "#6d5a00", "#8a2be2", "#9c2f2f"] as const;

export interface BoardCursor {
  id: number;
  name: string;
  x: number;
  y: number;
  color: string;
  /** O post-it que a pessoa ainda está escolhendo onde colocar. */
  note?: NoteColor;
}

/** Os cursores das outras pessoas no quadro e o envio do meu (#119). Fora do `BoardState`: mexer o mouse não redesenha o quadro. */
export class BoardCursors {
  private readonly shown = new Map<number, BoardCursor>();
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastSentAt = Number.NEGATIVE_INFINITY;
  private waiting: BoardCursorPoint | null | undefined;
  private sent: BoardCursorPoint | null = null;
  private mine: { x: number; y: number } | null = null;
  private note: NoteColor | null = null;

  constructor(
    private readonly send: (at: BoardCursorPoint | null) => boolean,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get list(): BoardCursor[] {
    return [...this.shown.values()];
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** `at` null: a pessoa tirou o ponteiro do quadro ou saiu. */
  apply(person: { id: number; name: string }, at: BoardCursorPoint | null): void {
    if (at === null) {
      if (this.shown.delete(person.id)) this.emit();
      return;
    }
    const color = this.shown.get(person.id)?.color ?? this.freeColor(person.id);
    this.shown.set(person.id, { ...person, ...at, color });
    this.emit();
  }

  /** Onde está o meu ponteiro, em unidades do quadro; null ao sair dele. */
  move(at: { x: number; y: number } | null): void {
    this.mine = at;
    this.waiting = at && {
      x: Math.min(BOARD_SIZE.width, Math.max(0, Math.round(at.x))),
      y: Math.min(BOARD_SIZE.height, Math.max(0, Math.round(at.y))),
      ...(this.note && { note: this.note }),
    };
    this.flush();
  }

  /** O post-it que levo no ponteiro até escolher o lugar; null ao colocar ou desistir. */
  carry(note: NoteColor | null): void {
    if (this.note === note) return;
    this.note = note;
    if (this.mine) this.move(this.mine);
  }

  /** O quadro fechou ou foi trocado por outro. */
  reset(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.waiting = undefined;
    this.sent = null;
    this.mine = null;
    if (this.shown.size === 0) return;
    this.shown.clear();
    this.emit();
  }

  private flush(): void {
    if (this.waiting === undefined || this.timer !== null) return;
    const wait = this.lastSentAt + CURSOR_SEND_MS - this.now();
    if (wait > 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush();
      }, wait);
      return;
    }
    const at = this.waiting;
    this.waiting = undefined;
    if (at?.x === this.sent?.x && at?.y === this.sent?.y && at?.note === this.sent?.note) return;
    this.lastSentAt = this.now();
    if (this.send(at)) this.sent = at;
  }

  /** Cada pessoa tende à mesma cor em todas as telas; se já está em uso aqui, pega a próxima livre. */
  private freeColor(id: number): string {
    const used = new Set([...this.shown.values()].map((cursor) => cursor.color));
    for (let i = 0; i < CURSOR_COLORS.length; i++) {
      const color = CURSOR_COLORS[(id + i) % CURSOR_COLORS.length]!;
      if (!used.has(color)) return color;
    }
    return CURSOR_COLORS[id % CURSOR_COLORS.length]!;
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
