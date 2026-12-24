import {
  BOARD_POINTS_MAX,
  BOARD_SIZE,
  BoardNoteText,
  BoardStroke,
  ERASER,
  HOLD_IDLE_MS,
  INK_POINTS_MAX,
  INK_STROKES_MAX,
  NOTE_SIZE,
  NOTES_MAX,
  NoteColor,
  STROKE_POINTS_MAX,
  STROKES_MAX,
  clampNotePosition,
  redundantStrokes,
  type BoardHolder,
  type BoardNote,
  type BoardOutcome,
  type StrokeColor,
  type StrokeSize,
} from "@workforces/protocol";
import { z } from "zod";

/** Evento de mudança de um quadro pronto para repassar a quem está com ele aberto (#119). */
export type BoardEvent =
  | { type: "boardNote"; note: BoardNote }
  | { type: "boardNoteGone"; id: number }
  | { type: "boardStrokePart"; id: number; color: StrokeColor; size: StrokeSize; points: number[] }
  | { type: "boardStrokeGone"; id: number };

/** Resposta de uma ação com `ref` no quadro (#119). `changed`: se alterou dados que vão ao banco. */
export interface BoardActionResult {
  result: BoardOutcome;
  id?: number;
  rev?: number;
  events: BoardEvent[];
  changed: boolean;
}

export interface NoteDraft {
  x: number;
  y: number;
  color: NoteColor;
  text: string;
}

export interface NoteChange {
  id: number;
  rev?: number;
  x?: number;
  y?: number;
  color?: NoteColor;
  text?: string;
}

export interface StrokePart {
  ref: number;
  color: StrokeColor;
  size: StrokeSize;
  points: number[];
  done: boolean;
}

const PersistedNote = z.object({
  id: z.number().int().min(1),
  rev: z.number().int().min(1),
  x: z.number().int().min(0).max(BOARD_SIZE.width - NOTE_SIZE),
  y: z.number().int().min(0).max(BOARD_SIZE.height - NOTE_SIZE),
  color: NoteColor,
  text: BoardNoteText,
});

const PersistedBoard = z.object({
  nextId: z.number().int().min(1),
  notes: z.array(PersistedNote).max(NOTES_MAX),
  strokes: z.array(BoardStroke).max(STROKES_MAX),
});

export type PersistedBoardData = z.infer<typeof PersistedBoard>;

interface NoteEntry {
  id: number;
  rev: number;
  x: number;
  y: number;
  color: NoteColor;
  text: string;
  heldBy: BoardHolder | null;
  heldAt: number;
}

interface ActiveStroke {
  ref: number;
  strokeId: number;
}

/** Limite de refs interrompidos lembrados por pessoa no mesmo quadro (traço apagado ou substituído). */
const DEAD_REFS_MAX = 64;

/**
 * Um quadro branco em memória, sem rede (#119). Confere limites, posse de post-it, revisões,
 * traços em andamento e gera os eventos a repassar a quem está com o quadro aberto.
 */
export class Board {
  /** Número único desta geração do quadro: muda ao carregar, começar/acabar reservado e limpar. */
  id: number;
  private nextId = 1;
  private readonly notes = new Map<number, NoteEntry>();
  private readonly strokes = new Map<number, BoardStroke>();
  /** Uma borracha terminou desde a última limpeza: pode haver traço todo apagado ocupando espaço. */
  private erased = false;
  /** Qual post-it cada pessoa segura agora (no máximo um por pessoa). */
  private readonly heldByUser = new Map<number, number>();
  /** O único traço em andamento permitido por pessoa. */
  private readonly activeStrokes = new Map<number, ActiveStroke>();
  /** Refs de traços apagados ou interrompidos no mesmo quadro: pedaço atrasado deles é ignorado sem criar traço novo. */
  private readonly deadRefs = new Map<number, Set<number>>();

  constructor(id = 1) {
    this.id = id;
  }

  /** Reconstrói um quadro a partir do JSON do banco; null se os dados estiverem corrompidos. */
  static fromData(raw: unknown, id = 1): Board | null {
    const parsed = PersistedBoard.safeParse(raw);
    if (!parsed.success) return null;
    const { nextId, notes, strokes } = parsed.data;
    const seenIds = new Set<number>();
    for (const note of notes) {
      if (note.id >= nextId || seenIds.has(note.id)) return null;
      seenIds.add(note.id);
    }
    for (const stroke of strokes) {
      if (stroke.id >= nextId || seenIds.has(stroke.id)) return null;
      seenIds.add(stroke.id);
    }
    if (strokes.reduce((total, stroke) => total + stroke.points.length / 2, 0) > BOARD_POINTS_MAX) return null;
    const board = new Board(id);
    board.nextId = nextId;
    for (const note of notes) {
      board.notes.set(note.id, { ...note, heldBy: null, heldAt: 0 });
    }
    for (const stroke of strokes) {
      board.strokes.set(stroke.id, { ...stroke, points: [...stroke.points] });
      if (stroke.color === ERASER) board.erased = true;
    }
    return board;
  }

  /** Estado do quadro para gravar no banco: nunca inclui `heldBy` nem estado de traço em andamento. */
  serialize(): PersistedBoardData {
    return {
      nextId: this.nextId,
      notes: [...this.notes.values()].map(({ id, rev, x, y, color, text }) => ({ id, rev, x, y, color, text })),
      strokes: this.copyStrokes(),
    };
  }

  private copyStrokes(): BoardStroke[] {
    return [...this.strokes.values()].map((stroke) => ({ ...stroke, points: [...stroke.points] }));
  }

  /** Cabe mais `strokes` traços e `points` pontos? A caneta para antes, para sempre sobrar borracha. */
  private fits(color: StrokeColor, strokes: number, points: number): boolean {
    let ink = strokes;
    let inkPoints = points;
    let total = points;
    for (const stroke of this.strokes.values()) {
      total += stroke.points.length / 2;
      if (stroke.color === ERASER) continue;
      ink++;
      inkPoints += stroke.points.length / 2;
    }
    if (this.strokes.size + strokes > STROKES_MAX || total > BOARD_POINTS_MAX) return false;
    return color === ERASER || (ink <= INK_STROKES_MAX && inkPoints <= INK_POINTS_MAX);
  }

  /** Falta espaço: tira o que já está todo apagado, sem mudar o desenho. */
  private dropErased(): BoardEvent[] {
    if (!this.erased) return [];
    this.erased = false;
    const busy = new Set([...this.activeStrokes.values()].map((active) => active.strokeId));
    return redundantStrokes([...this.strokes.values()], busy).map((id) => {
      this.strokes.delete(id);
      return { type: "boardStrokeGone", id };
    });
  }

  get used(): boolean {
    return this.notes.size > 0 || this.strokes.size > 0;
  }

  /** Cópia do quadro pronto para enviar em `board`. */
  snapshot(): { notes: BoardNote[]; strokes: BoardStroke[] } {
    return {
      notes: [...this.notes.values()].map((note) => this.toPublicNote(note)),
      strokes: this.copyStrokes(),
    };
  }

  /** Adiciona um post-it livre, corrigindo x e y para dentro da área do quadro. */
  add(draft: NoteDraft): BoardActionResult {
    if (this.notes.size >= NOTES_MAX) return { result: "full", events: [], changed: false };
    const { x, y } = clampNotePosition(draft.x, draft.y);
    const id = this.nextId++;
    const entry: NoteEntry = { id, rev: 1, x, y, color: draft.color, text: draft.text, heldBy: null, heldAt: 0 };
    this.notes.set(id, entry);
    return { result: "ok", id, rev: entry.rev, events: [{ type: "boardNote", note: this.toPublicNote(entry) }], changed: true };
  }

  /**
   * Segura o post-it para a pessoa (no máximo um por pessoa: solta o anterior se houver).
   * Se outra pessoa já segura, não faz nada.
   */
  hold(user: BoardHolder, id: number, now: number): BoardEvent[] {
    const note = this.notes.get(id);
    if (!note) return [];
    if (note.heldBy !== null && note.heldBy.id !== user.id) return [];
    if (note.heldBy !== null && note.heldBy.id === user.id) {
      note.heldAt = now;
      if (note.heldBy.name !== user.name) {
        note.heldBy = { id: user.id, name: user.name };
        return [{ type: "boardNote", note: this.toPublicNote(note) }];
      }
      return [];
    }
    const events: BoardEvent[] = [];
    const previousId = this.heldByUser.get(user.id);
    if (previousId !== undefined && previousId !== id) {
      const previous = this.notes.get(previousId);
      if (previous && previous.heldBy?.id === user.id) {
        previous.heldBy = null;
        previous.heldAt = 0;
        events.push({ type: "boardNote", note: this.toPublicNote(previous) });
      }
    }
    note.heldBy = { id: user.id, name: user.name };
    note.heldAt = now;
    this.heldByUser.set(user.id, id);
    events.push({ type: "boardNote", note: this.toPublicNote(note) });
    return events;
  }

  /** Solta o post-it se for esta pessoa quem segura. */
  drop(userId: number, id: number): BoardEvent[] {
    const note = this.notes.get(id);
    if (!note || note.heldBy?.id !== userId) return [];
    note.heldBy = null;
    note.heldAt = 0;
    this.heldByUser.delete(userId);
    return [{ type: "boardNote", note: this.toPublicNote(note) }];
  }

  /**
   * Altera x, y, cor ou texto de um post-it. Preso por outra pessoa dá `"held"`.
   * Livre: só vale se `rev` bater (desfazer e setas do teclado). Preso por si: renova o hold.
   */
  set(userId: number, change: NoteChange, now: number): BoardActionResult {
    const note = this.notes.get(change.id);
    if (!note) return { result: "changed", events: [], changed: false };
    if (note.heldBy !== null && note.heldBy.id !== userId) {
      return { result: "held", id: note.id, rev: note.rev, events: [], changed: false };
    }
    const holding = note.heldBy?.id === userId;
    if (!holding) {
      if (change.rev === undefined || change.rev !== note.rev) {
        return { result: "changed", id: note.id, rev: note.rev, events: [], changed: false };
      }
    } else if (change.rev !== undefined && change.rev !== note.rev) {
      return { result: "changed", id: note.id, rev: note.rev, events: [], changed: false };
    }

    if (holding) note.heldAt = now;

    const hasMutation = change.x !== undefined || change.y !== undefined || change.color !== undefined || change.text !== undefined;
    if (!hasMutation) {
      return { result: "ok", id: note.id, rev: note.rev, events: [], changed: false };
    }

    if (change.x !== undefined || change.y !== undefined) {
      const clamped = clampNotePosition(change.x ?? note.x, change.y ?? note.y);
      note.x = clamped.x;
      note.y = clamped.y;
    }
    if (change.color !== undefined) note.color = change.color;
    if (change.text !== undefined) note.text = change.text;
    note.rev++;
    return {
      result: "ok",
      id: note.id,
      rev: note.rev,
      events: [{ type: "boardNote", note: this.toPublicNote(note) }],
      changed: true,
    };
  }

  /** Apaga um post-it; preso por outro dá `"held"`, `rev` velho ou inexistente dá `"changed"`. */
  remove(userId: number, id: number, rev?: number): BoardActionResult {
    const note = this.notes.get(id);
    if (!note) return { result: "changed", events: [], changed: false };
    if (note.heldBy !== null && note.heldBy.id !== userId) {
      return { result: "held", id: note.id, rev: note.rev, events: [], changed: false };
    }
    if (rev !== undefined && note.rev !== rev) {
      return { result: "changed", id: note.id, rev: note.rev, events: [], changed: false };
    }
    if (note.heldBy?.id === userId) this.heldByUser.delete(userId);
    this.notes.delete(id);
    return { result: "ok", id, events: [{ type: "boardNoteGone", id }], changed: true };
  }

  /**
   * Recebe um pedaço de traço (`ref` agrupa os pedaços do mesmo traço de uma pessoa).
   * Pedaço atrasado de traço apagado ou interrompido no mesmo quadro é ignorado com `"changed"`.
   */
  stroke(userId: number, part: StrokePart): BoardActionResult {
    const dead = this.deadRefs.get(userId);
    if (dead?.has(part.ref)) {
      if (part.done) dead.delete(part.ref);
      return { result: "changed", events: [], changed: false };
    }

    const active = this.activeStrokes.get(userId);
    const incomingPoints = part.points.length / 2;

    if (active && active.ref === part.ref) {
      const existing = this.strokes.get(active.strokeId);
      if (!existing) {
        this.activeStrokes.delete(userId);
        return { result: "changed", events: [], changed: false };
      }
      if (incomingPoints === 0) {
        if (part.done) this.activeStrokes.delete(userId);
        return { result: "ok", id: existing.id, events: [], changed: false };
      }
      const tooLong = existing.points.length / 2 + incomingPoints > STROKE_POINTS_MAX;
      const freed = tooLong || this.fits(existing.color, 0, incomingPoints) ? [] : this.dropErased();
      if (part.done) this.activeStrokes.delete(userId);
      if (tooLong || !this.fits(existing.color, 0, incomingPoints)) {
        return { result: "full", id: existing.id, events: freed, changed: freed.length > 0 };
      }
      existing.points.push(...part.points);
      if (existing.color === ERASER) this.erased = true;
      return {
        result: "ok",
        id: existing.id,
        events: [...freed, { type: "boardStrokePart", id: existing.id, color: existing.color, size: existing.size, points: [...part.points] }],
        changed: true,
      };
    }

    // Novo traço: se havia outro em andamento desta pessoa, encerra o anterior onde parou.
    if (active) {
      this.markDeadRef(userId, active.ref);
      this.activeStrokes.delete(userId);
    }

    if (incomingPoints === 0) {
      return { result: "changed", events: [], changed: false };
    }
    const tooLong = incomingPoints > STROKE_POINTS_MAX;
    const freed = tooLong || this.fits(part.color, 1, incomingPoints) ? [] : this.dropErased();
    if (tooLong || !this.fits(part.color, 1, incomingPoints)) {
      return { result: "full", events: freed, changed: freed.length > 0 };
    }

    const id = this.nextId++;
    const stroke: BoardStroke = { id, color: part.color, size: part.size, points: [...part.points] };
    this.strokes.set(id, stroke);
    if (stroke.color === ERASER) this.erased = true;
    if (!part.done) this.activeStrokes.set(userId, { ref: part.ref, strokeId: id });
    return {
      result: "ok",
      id,
      events: [...freed, { type: "boardStrokePart", id, color: stroke.color, size: stroke.size, points: [...part.points] }],
      changed: true,
    };
  }

  /** Apaga um traço inteiro; inexistente dá `"changed"`. */
  erase(id: number): BoardActionResult {
    const stroke = this.strokes.get(id);
    if (!stroke) return { result: "changed", events: [], changed: false };
    this.strokes.delete(id);
    for (const [userId, active] of this.activeStrokes) {
      if (active.strokeId !== id) continue;
      this.markDeadRef(userId, active.ref);
      this.activeStrokes.delete(userId);
    }
    return { result: "ok", id, events: [{ type: "boardStrokeGone", id }], changed: true };
  }

  /** Limpa notas e traços sem reiniciar os ids; devolve true se havia conteúdo. */
  clear(nextBoardId?: number): boolean {
    const hadContent = this.used;
    if (nextBoardId !== undefined) this.id = nextBoardId;
    this.activeStrokes.clear();
    this.deadRefs.clear();
    this.notes.clear();
    this.heldByUser.clear();
    this.strokes.clear();
    this.erased = false;
    return hadContent;
  }

  /** A pessoa caiu, saiu da sala ou fechou o quadro: solta post-it e encerra o traço onde parou. */
  release(userId: number): BoardEvent[] {
    const events: BoardEvent[] = [];
    const noteId = this.heldByUser.get(userId);
    if (noteId !== undefined) {
      this.heldByUser.delete(userId);
      const note = this.notes.get(noteId);
      if (note && note.heldBy?.id === userId) {
        note.heldBy = null;
        note.heldAt = 0;
        events.push({ type: "boardNote", note: this.toPublicNote(note) });
      }
    }
    const active = this.activeStrokes.get(userId);
    if (active) {
      this.markDeadRef(userId, active.ref);
      this.activeStrokes.delete(userId);
    }
    return events;
  }

  /** Solta todos os post-its e encerra todos os traços em andamento (ao trocar para o quadro reservado). */
  releaseAll(): void {
    for (const note of this.notes.values()) {
      note.heldBy = null;
      note.heldAt = 0;
    }
    this.heldByUser.clear();
    this.activeStrokes.clear();
    this.deadRefs.clear();
  }

  /** Limpa refs bloqueados de uma pessoa quando ela abre ou reabre o quadro. */
  clearDeadRefs(userId: number): void {
    this.deadRefs.delete(userId);
  }

  /** Solta post-its parados há `HOLD_IDLE_MS`. */
  expire(now: number): BoardEvent[] {
    const events: BoardEvent[] = [];
    for (const [userId, noteId] of [...this.heldByUser]) {
      const note = this.notes.get(noteId);
      if (!note || note.heldBy?.id !== userId) {
        this.heldByUser.delete(userId);
        continue;
      }
      if (now - note.heldAt < HOLD_IDLE_MS) continue;
      this.heldByUser.delete(userId);
      note.heldBy = null;
      note.heldAt = 0;
      events.push({ type: "boardNote", note: this.toPublicNote(note) });
    }
    return events;
  }

  private markDeadRef(userId: number, ref: number): void {
    let set = this.deadRefs.get(userId);
    if (!set) {
      set = new Set();
      this.deadRefs.set(userId, set);
    }
    if (set.size >= DEAD_REFS_MAX) {
      const oldest = set.values().next().value;
      if (oldest !== undefined) set.delete(oldest);
    }
    set.add(ref);
  }

  private toPublicNote(entry: NoteEntry): BoardNote {
    return {
      id: entry.id,
      rev: entry.rev,
      x: entry.x,
      y: entry.y,
      color: entry.color,
      text: entry.text,
      heldBy: entry.heldBy ? { id: entry.heldBy.id, name: entry.heldBy.name } : null,
    };
  }
}
