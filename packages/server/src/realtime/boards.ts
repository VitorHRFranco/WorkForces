import type { Db } from "../db.js";
import { Board, type BoardEvent } from "./board.js";

/** Tempo sem novas mudanças até gravar o quadro da sala no banco (#119). */
export const BOARD_SAVE_DEBOUNCE_MS = 2_000;
/** Limite máximo de espera para gravar se estiverem mexendo sem parar (#119). */
export const BOARD_SAVE_MAX_WAIT_MS = 10_000;

/** Decisão 7 (#119): numa reunião, quem conduz, dono e admins podem limpar; sem reunião, qualquer pessoa na sala. */
export function canClearBoard(meetingHostId: number | null, userId: number, isAdmin: boolean): boolean {
  return meetingHostId === null || meetingHostId === userId || isAdmin;
}

interface DirtyEntry {
  firstAt: number;
  lastAt: number;
}

/**
 * Quadros brancos das salas do escritório (#119): o quadro da sala fica no SQLite (gravado via `flushDue` 2 s após
 * a última mudança, sem adiar mais de 10 s, ao fechar a porta e ao desligar); o quadro reservado fica só em memória.
 * Cada quadro recebe um número novo ao carregar, ao começar e acabar o reservado e ao limpar.
 */
export class Boards {
  private nextBoardId = 1;
  private readonly permanent = new Map<string, Board>();
  private readonly secret = new Map<string, Board>();
  private readonly dirty = new Map<string, DirtyEntry>();
  /** Evita inundar o log quando o disco falha várias vezes seguidas: volta a logar só depois de uma gravação dar certo. */
  private saveFailed = false;

  constructor(
    private readonly db: Db,
    private readonly now: () => number,
    private readonly log: (message: string) => void,
  ) {}

  /** O quadro ativo da sala agora: o reservado, se a sala estiver fechada; senão o permanente da sala. */
  of(room: string): Board {
    return this.secret.get(room) ?? this.permanentOf(room);
  }

  /** Há um quadro reservado (reunião fechada) ativo nesta sala? */
  isSecret(room: string): boolean {
    return this.secret.has(room);
  }

  /** O quadro reservado da sala tem algum post-it ou traço. */
  secretUsed(room: string): boolean {
    return this.secret.get(room)?.used ?? false;
  }

  /**
   * Inicia o quadro reservado em branco com número novo ao fechar a porta.
   * Grava mudanças pendentes do permanente e solta holds/traços em andamento nele.
   */
  startSecret(room: string): void {
    if (this.secret.has(room)) return;
    const perm = this.permanent.get(room);
    perm?.releaseAll();
    if (this.dirty.has(room)) this.writeRooms([room], this.now());
    this.secret.set(room, new Board(this.nextBoardId++));
  }

  /**
   * Encerra o quadro reservado (nunca vai ao banco nem ao log) e volta ao quadro da sala intacto
   * com um número novo, para nenhuma ação atrasada do reservado cair nele. Devolve true se havia reservado.
   */
  endSecret(room: string): boolean {
    if (!this.secret.delete(room)) return false;
    const perm = this.permanent.get(room);
    if (perm) perm.id = this.nextBoardId++;
    return true;
  }

  /** Limpa o quadro ativo da sala, dando-lhe um número novo; marca o permanente para gravar se havia conteúdo. */
  clear(room: string): boolean {
    const board = this.of(room);
    const hadContent = board.clear(this.nextBoardId++);
    if (hadContent) this.markDirty(room);
    return hadContent;
  }

  /** Marca o quadro da sala para gravação. Quadro reservado nunca entra na fila do banco. */
  markDirty(room: string): void {
    if (this.secret.has(room)) return;
    const now = this.now();
    const entry = this.dirty.get(room);
    if (entry) {
      entry.lastAt = now;
      if (now - entry.firstAt >= BOARD_SAVE_MAX_WAIT_MS) {
        this.writeRooms([room], now);
      }
    } else {
      this.dirty.set(room, { firstAt: now, lastAt: now });
    }
  }

  /** Grava as salas que já passaram do tempo de debounce (2 s) ou do limite máximo de espera (10 s). */
  flushDue(now: number = this.now()): void {
    if (this.dirty.size === 0) return;
    const due: string[] = [];
    for (const [room, entry] of this.dirty) {
      if (now - entry.firstAt >= BOARD_SAVE_MAX_WAIT_MS || now - entry.lastAt >= BOARD_SAVE_DEBOUNCE_MS) {
        due.push(room);
      }
    }
    if (due.length > 0) this.writeRooms(due, now);
  }

  /** Grava imediatamente todos os quadros permanentes pendentes (ao desligar o servidor). */
  flush(): void {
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
    const id = this.nextBoardId++;
    try {
      const row = this.db.prepare("select data from boards where room = ?").get(room) as { data: string } | undefined;
      if (!row) return new Board(id);
      const parsed: unknown = JSON.parse(row.data);
      const board = Board.fromData(parsed, id);
      if (board) return board;
      // Nunca registra o conteúdo do quadro no log.
      this.log(`board data for room "${room}" is invalid; starting with an empty board`);
      return new Board(id);
    } catch {
      this.log(`board data for room "${room}" could not be read; starting with an empty board`);
      return new Board(id);
    }
  }

  private writeRooms(rooms: readonly string[], now: number): void {
    const toWrite = rooms.filter((room) => this.permanent.has(room));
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
      this.saveFailed = false;
      for (const room of rooms) this.dirty.delete(room);
    } catch (error) {
      // Mantém em `dirty` para tentar de novo na próxima vez, mas só loga uma vez por sequência de falhas.
      if (!this.saveFailed) {
        this.saveFailed = true;
        this.log(`couldn't save board data: ${(error as Error).message}`);
      }
    }
  }
}
