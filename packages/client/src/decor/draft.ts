import { MAX_DECOR, decorContext, decorProblem, isMusicPiece, loosePieces, pieceImage, propDef, recolored, turned, withDevices, type DecorContext, type DecorPiece, type DecorProblem, type DecorState, type MapProp, type OfficeMap, type Point } from "@workforces/protocol";

/** A grade em que as peças andam, em pixels do mapa. */
export const DECOR_GRID = 8;
/** Até quantos px acima ou abaixo do mouse uma peça de parede procura a parede. */
const WALL_REACH = 64;

/** A peça em que a pessoa está mexendo. */
export interface Held {
  piece: DecorPiece;
  /** O lugar dela na lista; null: veio da bandeja e ainda não está no escritório. */
  slot: number | null;
  /** Por que ela não pode ficar ali. */
  problem: DecorProblem | null;
  /** Acompanhando o mouse; parada, a barra dela aparece ao lado. */
  following: boolean;
}

const keyOf = ({ sprite, x, y }: DecorPiece): string => `${sprite},${x},${y}`;
const sameList = (a: readonly DecorPiece[], b: readonly DecorPiece[]): boolean => a.length === b.length && a.map(keyOf).sort().join(";") === b.map(keyOf).sort().join(";");

/**
 * O que quem decora já mudou e ainda não salvou (#127). Não sabe nada de tela: a cena desenha `shown` e `held`. A lista `pieces` vale
 * sempre inteira: uma peça que não pode ficar onde está fica só na mão, e soltar a escolha a devolve ao lugar (ou à bandeja).
 */
export class Draft {
  /** O número da decoração de que este rascunho partiu. */
  readonly rev: number;
  private readonly rules: DecorContext;
  private readonly start: readonly DecorPiece[];
  private readonly original: readonly DecorPiece[];
  private list: readonly DecorPiece[];
  private hand: Held | null = null;
  /** De onde a grade da peça na mão conta. */
  private grid: Point = { x: 0, y: 0 };
  private past: (readonly DecorPiece[])[] = [];
  private future: (readonly DecorPiece[])[] = [];
  /** A peça da última seta: uma sequência delas é um passo só. */
  private nudged: number | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(map: OfficeMap, state: DecorState) {
    this.rev = state.rev;
    this.rules = decorContext(map);
    this.original = loosePieces(map);
    this.start = this.list = state.pieces ? withDevices(map, state.pieces) : this.original;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }

  /** As peças do rascunho, como seriam salvas agora. */
  get pieces(): readonly DecorPiece[] {
    return this.list;
  }

  get held(): Held | null {
    return this.hand;
  }

  /** A escolhida é um aparelho de som (#125): dá para trocar por outro, mas não mover, nem tirar. */
  get stays(): boolean {
    return this.hand !== null && isMusicPiece(this.hand.piece.sprite);
  }

  /** O lugar na lista dos aparelhos de som que dá para trocar: todos, menos o que já é o escolhido. */
  get devices(): number[] {
    return this.list.flatMap(({ sprite }, index) => (isMusicPiece(sprite) && index !== this.hand?.slot ? [index] : []));
  }

  /** As peças no lugar, sem a que está na mão. */
  get shown(): readonly DecorPiece[] {
    const slot = this.hand?.slot ?? null;
    return slot === null ? this.list : this.list.filter((_, index) => index !== slot);
  }

  get full(): boolean {
    return this.list.length >= MAX_DECOR;
  }

  get changed(): boolean {
    return !sameList(this.list, this.start);
  }

  get isOriginal(): boolean {
    return sameList(this.list, this.original);
  }

  get canUndo(): boolean {
    return this.past.length > 0 || !this.ready;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Nenhuma peça esperando um lugar: dá para salvar o que se vê. */
  get ready(): boolean {
    return this.hand === null || (this.hand.problem === null && !this.hand.following);
  }

  /** O que mandar ao servidor; null: as peças da planta. */
  result(): DecorPiece[] | null {
    return this.isOriginal ? null : [...this.list];
  }

  /** Pega uma peça nova da bandeja; `following: false` já a deixa no lugar, se couber (pelo teclado). */
  take(sprite: string, at: Point, following = true): boolean {
    if (this.full) return false;
    this.grid = { x: 0, y: 0 };
    this.hand = this.placed({ sprite, ...this.snap(at) }, null, following);
    if (!following) this.commit();
    this.tell();
    return true;
  }

  /** Escolhe a peça `index`, que já está no escritório. */
  pick(index: number): void {
    const piece = this.list[index];
    if (!piece) return;
    this.grid = { x: piece.x, y: piece.y };
    this.hand = { piece, slot: index, problem: null, following: false };
    this.nudged = null;
    this.tell();
  }

  /** Leva a peça na mão até este ponto da base dela, na grade de onde ela estava. */
  moveTo(at: Point): void {
    if (!this.hand || this.stays) return;
    const { piece, slot, following } = this.hand;
    const to = this.snap(at);
    const next = this.placed({ ...piece, ...to }, slot, true);
    if (following && next.piece.x === piece.x && next.piece.y === piece.y) return;
    this.hand = next;
    this.tell();
  }

  /** Solta a peça onde está. False se ela não pode ficar ali: uma nova continua na mão, e uma do escritório espera parada. */
  drop(): boolean {
    if (!this.hand) return false;
    const fits = this.hand.problem === null;
    if (fits || this.hand.slot !== null) this.hand = { ...this.hand, following: false };
    this.nudged = null;
    if (fits) this.commit();
    this.tell();
    return fits;
  }

  /** As setas: move a escolhida, passando por cima do que não pode. */
  nudge(dx: number, dy: number): void {
    if (!this.hand || this.stays) return;
    const { piece, slot, following } = this.hand;
    this.hand = { piece: { ...piece, x: piece.x + dx, y: piece.y + dy }, slot, problem: null, following };
    this.hand.problem = this.problemOf(this.hand.piece, slot);
    if (following) return this.tell();
    const again = slot !== null && this.nudged === slot;
    this.commit(again);
    this.nudged = this.hand.slot;
    this.tell();
  }

  turn(): void {
    this.become(this.hand && turned(this.hand.piece.sprite));
  }

  recolor(color: string): void {
    this.become(this.hand && recolored(this.hand.piece.sprite, color));
  }

  private become(sprite: string | null): void {
    if (!this.hand || sprite === null || sprite === this.hand.piece.sprite) return;
    const { piece, slot, following } = this.hand;
    this.hand = this.placed({ ...piece, sprite }, slot, following);
    this.nudged = null;
    if (!following) this.commit();
    this.tell();
  }

  /** Tira a peça escolhida do escritório. */
  remove(): void {
    if (!this.hand || this.stays) return;
    const { slot } = this.hand;
    this.hand = null;
    if (slot !== null) this.change(this.list.filter((_, index) => index !== slot));
    this.tell();
  }

  /** Solta a escolha: o que não coube volta para onde estava. */
  release(): void {
    if (!this.hand) return;
    this.hand = null;
    this.nudged = null;
    this.tell();
  }

  undo(): void {
    // O que está na mão sem caber ainda não é um passo: volta para onde estava.
    if (this.hand && !this.ready) return this.hand.slot === null ? this.release() : this.pick(this.hand.slot);
    this.travel(this.past, this.future);
  }

  redo(): void {
    this.travel(this.future, this.past);
  }

  private travel(from: (readonly DecorPiece[])[], to: (readonly DecorPiece[])[]): void {
    const list = from.pop();
    if (!list) return;
    to.push(this.list);
    this.list = list;
    this.hand = null;
    this.nudged = null;
    this.tell();
  }

  /** Põe de volta as peças que vieram com a planta. */
  reset(): void {
    this.hand = null;
    if (!this.isOriginal) this.change(this.original);
    this.tell();
  }

  /**
   * A peça sob este ponto do mapa: a mais à frente cujo desenho o tem (`opaque` recebe o ponto em pixels do desenho), e o tapete por
   * último. Null também quando um móvel da planta está na frente dela.
   */
  at(point: Point, opaque: (sprite: string, x: number, y: number) => boolean): number | null {
    const isRug = ({ sprite }: MapProp) => propDef(sprite)?.place === "rug";
    const all: { prop: MapProp; index: number | null }[] = [...this.rules.fixed.map((prop) => ({ prop, index: null })), ...this.list.map((prop, index) => ({ prop, index }))];
    // A ordem do desenho: os tapetes embaixo, e os outros pela base.
    const front = all.sort((a, b) => Number(isRug(a.prop)) - Number(isRug(b.prop)) || b.prop.y - a.prop.y || (b.index ?? -1) - (a.index ?? -1));
    const hit = front.find(({ prop }) => {
      const { x, y, width, height } = pieceImage(prop);
      const inside = { x: Math.floor(point.x - x), y: Math.floor(point.y - y) };
      return inside.x >= 0 && inside.y >= 0 && inside.x < width && inside.y < height && opaque(prop.sprite, inside.x, inside.y);
    });
    return hit?.index ?? null;
  }

  private snap(at: Point): Point {
    const along = (value: number, from: number) => from + Math.round((value - from) / DECOR_GRID) * DECOR_GRID;
    return { x: along(at.x, this.grid.x), y: along(at.y, this.grid.y) };
  }

  private problemOf(piece: DecorPiece, slot: number | null): DecorProblem | null {
    return decorProblem(this.rules, piece, slot === null ? this.list : this.list.filter((_, index) => index !== slot));
  }

  /** A peça na mão neste lugar; uma de parede encaixa na parede mais perto. */
  private placed(piece: DecorPiece, slot: number | null, following: boolean): Held {
    const problem = this.problemOf(piece, slot);
    if (problem === "notWall") {
      for (let by = DECOR_GRID; by <= WALL_REACH; by += DECOR_GRID) {
        for (const y of [piece.y - by, piece.y + by]) {
          const other = this.problemOf({ ...piece, y }, slot);
          if (other !== "notWall" && other !== "outside") return { piece: { ...piece, y }, slot, problem: other, following };
        }
      }
    }
    return { piece, slot, problem, following };
  }

  /** A peça na mão vale onde está: entra na lista. */
  private commit(sameStep = false): void {
    if (!this.hand || this.hand.problem !== null) return;
    const { piece, slot } = this.hand;
    if (slot === null) {
      this.change([...this.list, piece]);
      this.hand = { ...this.hand, slot: this.list.length - 1 };
      return;
    }
    if (keyOf(this.list[slot]!) !== keyOf(piece)) this.change(this.list.map((old, index) => (index === slot ? piece : old)), sameStep);
  }

  private change(list: readonly DecorPiece[], sameStep = false): void {
    if (!sameStep) this.past.push(this.list);
    this.future = [];
    this.list = list;
  }
}
