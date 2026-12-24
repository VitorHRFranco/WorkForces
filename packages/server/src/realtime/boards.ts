import type { Db } from "../db.js";
import { Board, type BoardEvent } from "./board.js";

/** Tempo sem novas mudanças até gravar o quadro da sala no banco (#119). */
export const BOARD_SAVE_DEBOUNCE_MS = 2_000;
/** Limite máximo de espera para gravar se estiverem mexendo sem parar (#119). */
export const BOARD_SAVE_MAX_WAIT_MS = 10_000;

export interface BoardsOptions {
  debounceMs?: number;
  maxWaitMs?: number;
}

/** Decisão 7 (#119): numa reunião, quem conduz, dono e admins podem limpar; sem reunião, qualquer pessoa na sala. */
export function canClearBoard(meetingHostId: number | null, userId: number, isAdmin: boolean): boolean {
  return meetingHostId === null || meetingHostId === userId || isAdmin;
}

interface DirtyEntry {
  firstAt: number;
  lastAt: number;
}

/**
 * Quadros brancos das salas do escritório (#119): o quadro da sala fica no SQLite (gravado 2 s após a última mudança,
 * sem nunca adiar mais de 10 s, e ao desligar); o quadro reservado de reunião fechada fica só em memória.
 */
export class Boards {
  private readonly permanent = new Map<string, Board>();
  private readonly secret = new Map<string, Board>();
  private readonly dirty = new Map<string, DirtyEntry>();
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly db: Db,
    private readonly now: () => number,
    private readonly log: (message: string) => void,
    options: BoardsOptions = {},
  ) {
    this.debounceMs = options.debounceMs ?? BOARD_SAVE_DEBOUNCE_MS;
    this.maxWaitMs = options.maxWaitMs ?? BOARD_SAVE_MAX_WAIT_MS;
  }

  /** O quadro ativo da sala agora: o reservado, se a sala estiver fechada; senão o permanente da sala. */
  of(room: string): Board {
    return this.secret.get(room) ?? this.permanentOf(room);
  }

  /** Há um quadro reservado (reunião fechada) ativo nesta sala? */
  isSecret(room: string): boolean {
    return this.secret.has(room);
  }

  /**
   * Inicia o quadro reservado em branco ao fechar a porta. Encerra holds e traços em andamento no quadro da sala
   * e bloqueia pedaços atrasados deles no reservado.
   */
  startSecret(room: string): void {
    if (this.secret.has(room)) return;
    const perm = this.permanent.get(room);
    const activeRefs = perm ? perm.releaseAll() : [];
    if (this.dirty.has(room)) {
      this.writeRooms([room], this.now());
      if (this.dirty.size === 0) this.clearTimers();
    }
    const secretBoard = new Board();
    if (activeRefs.length > 0) secretBoard.blockRefs(activeRefs);
    this.secret.set(room, secretBoard);
  }

  /**
   * Encerra o quadro reservado (nunca vai ao banco nem ao log) e volta ao quadro da sala intacto,
   * bloqueando pedaços atrasados do reservado. Devolve true se havia quadro reservado.
   */
  endSecret(room: string): boolean {
    const secretBoard = this.secret.get(room);
    if (!secretBoard) return false;
    const activeRefs = secretBoard.activeRefs();
    this.secret.delete(room);
    if (activeRefs.length > 0) {
      this.permanentOf(room).blockRefs(activeRefs);
    }
    return true;
  }

  /** Marca o quadro da sala para gravação. Quadro reservado nunca entra na fila do banco. */
  markDirty(room: string): void {
    if (this.secret.has(room)) return;
    const now = this.now();
    const entry = this.dirty.get(room);
    if (entry) {
      entry.lastAt = now;
      if (now - entry.firstAt >= this.maxWaitMs) {
        this.writeRooms([room], now);
        if (this.dirty.size === 0) this.clearTimers();
        return;
      }
    } else {
      this.dirty.set(room, { firstAt: now, lastAt: now });
    }
    this.scheduleTimers(now);
  }

  /** Grava as salas que já passaram do tempo de debounce ou do limite máximo de espera. */
  flushDue(now: number = this.now()): void {
    if (this.dirty.size === 0) return;
    const due: string[] = [];
    for (const [room, entry] of this.dirty) {
      if (now - entry.firstAt >= this.maxWaitMs || now - entry.lastAt >= this.debounceMs) {
        due.push(room);
      }
    }
    if (due.length === 0) return;
    this.writeRooms(due, now);
    if (this.dirty.size === 0) this.clearTimers();
  }

  /** Grava imediatamente todos os quadros permanentes pendentes (usado pelos timers e ao desligar o servidor). */
  flush(): void {
    this.clearTimers();
    if (this.dirty.size === 0) return;
    this.writeRooms([...this.dirty.keys()], this.now());
  }

  /** Solta o post-it e encerra o traço da pessoa no quadro ativo da sala (sem carregar do banco se ainda não abriu). */
  release(room: string, userId: number): BoardEvent[] {
    const board = this.secret.get(room) ?? this.permanent.get(room);
    return board ? board.release(userId) : [];
  }

  /** Expira holds parados há `HOLD_IDLE_MS` em todos os quadros ativos carregados. */
  expire(now: number): { room: string; events: BoardEvent[] }[] {
    const out: { room: string; events: BoardEvent[] }[] = [];
    const rooms = new Set<string>([...this.permanent.keys(), ...this.secret.keys()]);
    for (const room of rooms) {
      const board = this.secret.get(room) ?? this.permanent.get(room);
      if (!board) continue;
      const events = board.expire(now);
      if (events.length > 0) out.push({ room, events });
    }
    return out;
  }

  private permanentOf(room: string): Board {
    let board = this.permanent.get(room);
    if (board) return board;
    board = this.loadRoom(room);
    this.permanent.set(room, board);
    return board;
  }

  private loadRoom(room: string): Board {
    try {
      const row = this.db.prepare("select data from boards where room = ?").get(room) as { data: string } | undefined;
      if (!row) return new Board();
      const parsed: unknown = JSON.parse(row.data);
      const board = Board.fromData(parsed);
      if (board) return board;
      // Nunca registra o conteúdo do quadro no log.
      this.log(`board data for room "${room}" is invalid; starting with an empty board`);
      return new Board();
    } catch {
      this.log(`board data for room "${room}" could not be read; starting with an empty board`);
      return new Board();
    }
  }

  private writeRooms(rooms: readonly string[], now: number): void {
    const toWrite = rooms.filter((room) => !this.secret.has(room) && this.permanent.has(room));
    if (toWrite.length === 0) {
      for (const room of rooms) this.dirty.delete(room);
      return;
    }
    try {
      const upsert = this.db.prepare(
        "insert into boards (room, data, updated_at) values (?, ?, ?) on conflict(room) do update set data = excluded.data, updated_at = excluded.updated_at",
      );
      this.db.transaction(() => {
        for (const room of toWrite) {
          const board = this.permanent.get(room)!;
          upsert.run(room, JSON.stringify(board.serialize()), now);
        }
      })();
      for (const room of rooms) this.dirty.delete(room);
    } catch (error) {
      this.log(`couldn't save board data: ${(error as Error).message}`);
    }
  }

  private scheduleTimers(now: number): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.flush();
    }, this.debounceMs);
    this.debounceTimer.unref();

    if (!this.maxTimer) {
      let earliest = now;
      for (const entry of this.dirty.values()) {
        if (entry.firstAt < earliest) earliest = entry.firstAt;
      }
      const wait = Math.max(0, this.maxWaitMs - (now - earliest));
      this.maxTimer = setTimeout(() => {
        this.maxTimer = null;
        this.flush();
      }, wait);
      this.maxTimer.unref();
    }
  }

  private clearTimers(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.maxTimer) clearTimeout(this.maxTimer);
    this.debounceTimer = null;
    this.maxTimer = null;
  }
}
