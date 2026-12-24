import {
  BOARD_SIZE,
  NOTE_SIZE,
  STROKE_POINTS_MAX,
  ERASER,
  clampNotePosition,
  erasesAny,
  type BoardHolder,
  type BoardNote,
  type BoardOutcome,
  type BoardStroke,
  type ClientToServer,
  type NoteColor,
  type StrokeColor,
  type StrokeSize,
  type ServerToClient,
} from "@workforces/protocol";
import { BoardCursors } from "./board-cursors";
import { BoardUndo, type NoteValues, type UndoEntry } from "./board-undo";
import { simplifyPoints } from "./strokes";

export type BoardClientMessage = Extract<ClientToServer, { type: `board${string}` }>;

/** Limite de envio do app para o quadro (o servidor aceita 30/s; ficar em 20/s dá margem segura). */
export const BOARD_CLIENT_RATE = 20;
/** Quantas mensagens da fila ainda saem ao fechar o quadro, antes do `boardClose`. */
const CLOSE_FLUSH_MAX = 4;
/** Sem `boardResult` nesse tempo após o envio efetivo, o app pede o quadro de novo (`boardOpen`). */
export const BOARD_RESULT_TIMEOUT_MS = 5_000;
/** Intervalo de envio de pedaços de traço enquanto a pessoa desenha. */
export const STROKE_FLUSH_MS = 100;

export type BoardNotice =
  | { kind: "full" }
  | { kind: "changed" }
  | { kind: "held"; name: string }
  | { kind: "cleared"; name: string };

export interface EditingDraft {
  noteId: number;
  text: string;
  /** O último texto já posto na fila: parado, o app não manda nada e o servidor solta o post-it em 60 s. */
  sentText: string;
  prev: NoteValues;
  newlyCreated: boolean;
}

export interface LiveStroke {
  ref: number;
  tempId: number;
  serverId: number | null;
  color: StrokeColor;
  size: StrokeSize;
  /** Todos os pontos já desenhados deste traço (unidades do quadro). */
  points: number[];
  /** Pontos brutos acumulados desde o último pedaço enfileirado. */
  pendingRaw: number[];
  /** Quantos pares (x, y) já foram enfileirados para o servidor neste traço. */
  sentPoints: number;
  /** Todos os pontos já enfileirados para o servidor (garante paridade exata ao finalizar). */
  sentAllPoints: number[];
  /** Último ponto enviado ao servidor (ancora a simplificação do próximo pedaço sem lacuna). */
  lastSentPoint: [number, number] | null;
}

type QueuedItem =
  | { kind: "noteAdd"; board: number; ref: number; x: number; y: number; color: NoteColor; text: string }
  | { kind: "noteHold"; board: number; id: number }
  | { kind: "noteDrop"; board: number; id: number }
  | { kind: "noteSet"; board: number; ref: number; id: number; rev?: number; x?: number; y?: number; color?: NoteColor; text?: string }
  | { kind: "noteRemove"; board: number; ref: number; id: number; rev?: number }
  | { kind: "stroke"; board: number; ref: number; color: StrokeColor; size: StrokeSize; points: number[]; done: boolean }
  | { kind: "erase"; board: number; ref: number; id: number }
  | { kind: "clear"; board: number };

type PendingAction =
  | { ref: number; sentAt: number | null; kind: "addNote"; tempId: number }
  | { ref: number; sentAt: number | null; kind: "setNote"; noteId: number; backup: BoardNote; fromUndo?: boolean }
  | { ref: number; sentAt: number | null; kind: "removeNote"; noteId: number; backup: BoardNote | null }
  | { ref: number; sentAt: number | null; kind: "stroke"; tempId: number; serverId: number | null; done: boolean }
  | { ref: number; sentAt: number | null; kind: "erase"; strokeId: number; backup: BoardStroke };

export interface BoardStateDeps {
  me(): BoardHolder;
  send(message: BoardClientMessage): boolean;
  now?: () => number;
  onNotice?: (notice: BoardNotice) => void;
  onClosedByServer?: () => void;
}

/** A ordem do servidor (o `id`), para a borracha apagar o mesmo em todas as telas; o que espera resposta fica por cima. */
function inOrder(strokes: BoardStroke[]): BoardStroke[] {
  const place = (stroke: BoardStroke) => (stroke.id > 0 ? stroke.id : Number.MAX_SAFE_INTEGER / 2 - stroke.id);
  return strokes.sort((a, b) => place(a) - place(b));
}

/**
 * Estado local do quadro branco no app (#119): aplica ações otimistas, junta mudanças seguidas numa fila <= 20/s,
 * liga cada `ref` ao `id` devolvido pelo servidor, mantém a pilha de desfazer e ressincroniza se faltar resposta.
 */
export class BoardState {
  room: string | null = null;
  boardId: number | null = null;
  secret = false;
  canClear = false;
  loaded = false;
  notes: BoardNote[] = [];
  strokes: BoardStroke[] = [];
  /** Traço sendo desenhado agora pelo próprio usuário (desenhado na camada viva, sem duplicar). */
  liveStroke: LiveStroke | null = null;
  /** Rascunho do post-it sendo escrito agora, usado para restaurar na reconexão do mesmo quadro. */
  editing: EditingDraft | null = null;
  readonly undo = new BoardUndo();
  readonly cursors = new BoardCursors((at) => this.boardId !== null && this.deps.send({ type: "boardCursorMove", board: this.boardId, at }));
  private readonly listeners = new Set<() => void>();

  private nextRef = 1;
  private nextTempId = 0;
  private readonly queue: QueuedItem[] = [];
  private readonly sentTimes: number[] = [];
  private readonly pending = new Map<number, PendingAction>();
  /** Mapeia tempId negativo -> id real do servidor (para destravar itens na fila e undo). */
  private readonly idMap = new Map<number, number>();
  /** Chave estável para a UI não remontar um post-it quando o tempId negativo vira id real do servidor. */
  private readonly noteKeys = new Map<number, number>();
  /** Ids de traços criados localmente cujos pontos já estão refletidos em `strokes`/`liveStroke`. */
  private readonly ownStrokeIds = new Map<number, { ref: number; receivedPoints: number }>();
  /** Esperando o snapshot após uma reconexão: decide se restaura `editing` (mesmo `board`) ou descarta (outro `board`). */
  private awaitingReconnect = false;
  private lastResyncAt = Number.NEGATIVE_INFINITY;
  private readonly now: () => number;

  constructor(private readonly deps: BoardStateDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  /** Avisa a cada mudança; devolve como parar de ouvir. Só a janela do quadro ouve: desenhar não redesenha o escritório. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get canUndo(): boolean {
    return this.loaded && this.undo.canUndo;
  }

  get queueLength(): number {
    return this.queue.length;
  }

  /** Chave estável de renderização para um post-it (não muda quando `tempId` vira `id` real). */
  noteKey(id: number): number {
    return this.noteKeys.get(id) ?? id;
  }

  /** Resolve um id local (possivelmente negativo) para o id atual do post-it. */
  resolveNoteId(id: number): number {
    return this.resolveId(id);
  }

  /** Abre o quadro de uma sala e pede o estado atual ao servidor. */
  open(room: string): void {
    this.cursors.reset();
    this.room = room;
    this.loaded = false;
    this.boardId = null;
    this.secret = false;
    this.canClear = false;
    this.notes = [];
    this.strokes = [];
    this.liveStroke = null;
    this.editing = null;
    this.awaitingReconnect = false;
    this.noteKeys.clear();
    this.clearTransient();
    this.undo.clear();
    this.sendRaw({ type: "boardOpen", room });
    this.emit();
  }

  /** Fecha o quadro por ação do usuário e avisa o servidor. */
  close(): void {
    if (this.room === null) return;
    this.flushOnClose();
    this.cursors.reset();
    this.room = null;
    this.loaded = false;
    this.boardId = null;
    this.liveStroke = null;
    this.editing = null;
    this.awaitingReconnect = false;
    this.noteKeys.clear();
    this.clearTransient();
    this.undo.clear();
    this.deps.send({ type: "boardClose" });
    this.emit();
  }

  /** Chamado após `welcome` de reconexão com o quadro ainda aberto: pede o quadro de novo sem perder rascunho ainda. */
  onReconnect(): void {
    if (this.room === null) return;
    this.awaitingReconnect = true;
    this.liveStroke = null;
    this.clearTransient();
    this.sendRaw({ type: "boardOpen", room: this.room });
    this.emit();
  }

  /** Pede o quadro de novo (timeout de ação otimista ou recuperação). */
  requestResync(): void {
    if (this.room === null) return;
    this.lastResyncAt = this.now();
    this.sendRaw({ type: "boardOpen", room: this.room });
  }

  /** Aplica uma mensagem do quadro vinda do servidor. */
  apply(message: ServerToClient): void {
    if (this.room === null) return;

    if (message.type === "boardClosed") {
      this.cursors.reset();
      this.room = null;
      this.loaded = false;
      this.boardId = null;
      this.liveStroke = null;
      this.editing = null;
      this.awaitingReconnect = false;
      this.noteKeys.clear();
      this.clearTransient();
      this.undo.clear();
      this.emit();
      this.deps.onClosedByServer?.();
      return;
    }

    if (message.type === "board") {
      if (message.room !== this.room) return;
      // Um servidor reiniciado recomeça os números: o reservado e o da sala nunca são o mesmo quadro.
      const sameBoard = this.loaded && this.boardId === message.board && this.secret === message.secret;
      const reconnected = this.awaitingReconnect;
      this.awaitingReconnect = false;

      const prevEditing = this.editing;
      if (!sameBoard || reconnected) this.cursors.reset();
      this.boardId = message.board;
      this.secret = message.secret;
      this.canClear = message.canClear;
      this.loaded = true;
      if (message.clearedBy && message.clearedBy.id !== this.deps.me().id) this.deps.onNotice?.({ kind: "cleared", name: message.clearedBy.name });

      if (!sameBoard) {
        // Quadro novo (abertura, porta fechou/abriu, alguém limpou): substitui tudo e descarta edição do quadro anterior.
        this.notes = message.notes.map((n) => ({ ...n, heldBy: n.heldBy ? { ...n.heldBy } : null }));
        this.strokes = message.strokes.map((s) => ({ ...s, points: [...s.points] }));
        this.liveStroke = null;
        this.editing = null;
        this.noteKeys.clear();
        this.clearTransient();
        this.undo.clear();
        this.emit();
        return;
      }

      if (reconnected) {
        // Reconexão no MESMO quadro: substitui pelo estado real sem duplicar, e restaura edição se o post-it ainda está livre.
        this.notes = message.notes.map((n) => ({ ...n, heldBy: n.heldBy ? { ...n.heldBy } : null }));
        this.strokes = message.strokes.map((s) => ({ ...s, points: [...s.points] }));
        this.liveStroke = null;
        this.clearTransient();
        this.editing = null;
        if (prevEditing && prevEditing.noteId > 0) {
          const target = this.notes.find((n) => n.id === prevEditing.noteId);
          const me = this.deps.me();
          if (target && (target.heldBy === null || target.heldBy.id === me.id)) {
            this.editing = { ...prevEditing, sentText: prevEditing.text };
            this.holdNote(target.id);
            if (target.text !== prevEditing.text) {
              this.setNote(target.id, { text: prevEditing.text }, { useRev: false });
            }
          } else if (target && target.heldBy !== null) {
            this.deps.onNotice?.({ kind: "held", name: target.heldBy.name });
          }
        }
        this.emit();
        return;
      }

      // Mesmo quadro sem reconexão (ex.: mudança de canClear ou resync por timeout): preserva o rascunho se ainda está livre/nosso.
      const me = this.deps.me();
      this.notes = message.notes.map((n) => ({ ...n, heldBy: n.heldBy ? { ...n.heldBy } : null }));
      this.strokes = message.strokes.map((s) => ({ ...s, points: [...s.points] }));
      this.liveStroke = null;
      this.clearTransient();
      if (prevEditing) {
        const target = this.notes.find((n) => n.id === prevEditing.noteId);
        if (!target || (target.heldBy !== null && target.heldBy.id !== me.id)) {
          this.editing = null;
        }
      }
      this.emit();
      return;
    }

    if (!this.loaded) return;

    if (message.type === "boardCursor") {
      this.cursors.apply(message.person, message.at);
      return;
    }

    if (message.type === "boardResult") {
      this.handleResult(message.ref, message.result, message.id, message.rev);
      this.drainQueue();
      this.emit();
      return;
    }

    if (message.type === "boardNote") {
      const incoming: BoardNote = { ...message.note, heldBy: message.note.heldBy ? { ...message.note.heldBy } : null };
      const me = this.deps.me();
      const heldByOther = incoming.heldBy !== null && incoming.heldBy.id !== me.id;
      // Se outra pessoa pegou o post-it que estávamos tentando editar, desfaz a edição local e avisa.
      if (this.editing && this.editing.noteId === incoming.id && heldByOther) {
        this.editing = null;
        this.deps.onNotice?.({ kind: "held", name: incoming.heldBy!.name });
      }
      const removing = this.pendingRemovalOf(incoming.id);
      if (removing) {
        // Já apagado aqui: não volta à tela, mas se o servidor recusar é assim que ele está.
        removing.backup = incoming;
        return;
      }
      const idx = this.notes.findIndex((n) => n.id === incoming.id);
      if (idx >= 0) {
        const current = this.notes[idx]!;
        let nextNote = incoming;
        if (!heldByOther) {
          const isEditingMe = this.editing?.noteId === incoming.id;
          const hasPendingSet = this.hasPendingOrQueuedSetFor(incoming.id);
          if (isEditingMe) {
            // Enquanto editamos o texto (mesmo antes do boardNoteHold voltar do addNote), mantém o texto e o hold locais.
            nextNote = {
              ...incoming,
              ...(hasPendingSet ? { x: current.x, y: current.y, color: current.color } : {}),
              text: this.editing!.text,
              heldBy: incoming.heldBy ?? { ...me },
            };
          } else if (hasPendingSet && (incoming.heldBy?.id === me.id || current.heldBy?.id === me.id || incoming.rev <= current.rev)) {
            // Com mudanças minhas em voo ou na fila, o eco de uma mais antiga não puxa o post-it para trás.
            nextNote = {
              ...incoming,
              x: current.x,
              y: current.y,
              color: current.color,
              text: current.text,
            };
          }
        }
        this.notes = this.notes.map((n, i) => (i === idx ? nextNote : n));
      } else {
        this.notes = [...this.notes, incoming];
      }
      this.emit();
      return;
    }

    if (message.type === "boardNoteGone") {
      if (this.editing?.noteId === message.id) this.editing = null;
      const removing = this.pendingRemovalOf(message.id);
      if (removing) removing.backup = null;
      const before = this.notes.length;
      this.notes = this.notes.filter((n) => n.id !== message.id);
      if (this.notes.length !== before) this.emit();
      return;
    }

    if (message.type === "boardStrokePart") {
      // Se este pedaço é eco do nosso próprio traço já aplicado localmente, não duplica pontos.
      const own = this.ownStrokeIds.get(message.id);
      if (own) {
        own.receivedPoints += message.points.length;
        const live = this.liveStroke;
        if (live && live.serverId === message.id) {
          return;
        }
        const existing = this.strokes.find((s) => s.id === message.id);
        if (existing) {
          // Já está na lista estática com todos os pontos locais; evita duplicar ou piscar.
          return;
        }
      }
      const idx = this.strokes.findIndex((s) => s.id === message.id);
      if (idx >= 0) {
        const current = this.strokes[idx]!;
        this.strokes = this.strokes.map((s, i) =>
          i === idx ? { ...current, points: [...current.points, ...message.points] } : s,
        );
      } else {
        this.strokes = inOrder([...this.strokes, { id: message.id, color: message.color, size: message.size, points: [...message.points] }]);
      }
      this.emit();
      return;
    }

    if (message.type === "boardStrokeGone") {
      this.ownStrokeIds.delete(message.id);
      if (this.liveStroke?.serverId === message.id) this.liveStroke = null;
      this.strokes = this.strokes.filter((s) => s.id !== message.id);
      this.emit();
    }
  }

  /** Cria um post-it otimisticamente e enfileira o `boardNoteAdd`. Devolve o id local (negativo até o servidor confirmar). */
  addNote(
    x: number,
    y: number,
    color: NoteColor,
    text = "",
    options: { autoEdit?: boolean; recordUndo?: boolean } = {},
  ): number | null {
    if (!this.loaded || this.boardId === null) return null;
    const pos = clampNotePosition(x, y);
    const tempId = --this.nextTempId;
    this.noteKeys.set(tempId, tempId);
    const ref = this.nextRef++;
    const me = this.deps.me();
    const optimistic: BoardNote = {
      id: tempId,
      rev: 1,
      x: pos.x,
      y: pos.y,
      color,
      text,
      heldBy: options.autoEdit ? { ...me } : null,
    };
    this.notes = [...this.notes, optimistic];
    this.pending.set(ref, {
      ref,
      sentAt: null,
      kind: "addNote",
      tempId,
    });
    this.enqueue({ kind: "noteAdd", board: this.boardId, ref, x: pos.x, y: pos.y, color, text });
    if (options.autoEdit) {
      this.editing = {
        noteId: tempId,
        text,
        sentText: text,
        prev: { x: pos.x, y: pos.y, color, text },
        newlyCreated: text.trim() === "",
      };
      this.enqueue({ kind: "noteHold", board: this.boardId, id: tempId });
    }
    if (options.recordUndo !== false && !options.autoEdit) {
      this.undo.push({ kind: "addNote", noteId: tempId, expectedRev: 1 });
    }
    this.drainQueue();
    this.emit();
    return tempId;
  }

  /** Pede para segurar um post-it antes de arrastar ou escrever. */
  holdNote(id: number): boolean {
    if (!this.loaded || this.boardId === null) return false;
    const realId = this.resolveId(id);
    const note = this.notes.find((n) => n.id === realId);
    if (!note) return false;
    const me = this.deps.me();
    if (note.heldBy !== null && note.heldBy.id !== me.id) {
      this.deps.onNotice?.({ kind: "held", name: note.heldBy.name });
      return false;
    }
    if (note.heldBy?.id !== me.id) {
      // Uma pessoa segura no máximo um post-it: solta o anterior localmente.
      this.notes = this.notes.map((n) => {
        if (n.id === realId) return { ...n, heldBy: { ...me } };
        if (n.heldBy?.id === me.id) return { ...n, heldBy: null };
        return n;
      });
    }
    this.enqueue({ kind: "noteHold", board: this.boardId, id: realId });
    this.drainQueue();
    this.emit();
    return true;
  }

  /** Solta o post-it que estávamos segurando. */
  dropNote(id: number): void {
    if (!this.loaded || this.boardId === null) return;
    const realId = this.resolveId(id);
    const me = this.deps.me();
    const note = this.notes.find((n) => n.id === realId);
    if (!note || note.heldBy?.id !== me.id) return;
    this.notes = this.notes.map((n) => (n.id === realId ? { ...n, heldBy: null } : n));
    this.enqueue({ kind: "noteDrop", board: this.boardId, id: realId });
    this.drainQueue();
    this.emit();
  }

  /** Começa a escrever num post-it existente (segura primeiro). */
  startEditing(id: number): boolean {
    const realId = this.resolveId(id);
    const note = this.notes.find((n) => n.id === realId);
    if (!note) return false;
    if (!this.holdNote(realId)) return false;
    this.editing = {
      noteId: realId,
      text: note.text,
      sentText: note.text,
      prev: { x: note.x, y: note.y, color: note.color, text: note.text },
      newlyCreated: false,
    };
    this.emit();
    return true;
  }

  /** Atualiza o rascunho de texto em edição na tela (o envio periódico de 500 ms chama `flushEditingText`). */
  updateEditingDraft(text: string): void {
    if (!this.editing) return;
    this.editing = { ...this.editing, text };
    const id = this.editing.noteId;
    this.notes = this.notes.map((n) => (n.id === id ? { ...n, text } : n));
    this.emit();
  }

  /** Manda o texto do post-it em edição se mudou desde o último envio (escrever renova os 60 s no servidor). */
  flushEditingText(): void {
    const draft = this.editing;
    if (!draft || draft.text === draft.sentText || !this.loaded || this.boardId === null) return;
    this.editing = { ...draft, sentText: draft.text };
    this.sendText(draft.noteId, draft.text);
  }

  /** Segura de novo antes do texto: depois de 60 s parado o servidor soltou o post-it. */
  private sendText(id: number, text: string): void {
    if (this.boardId === null) return;
    if (!this.queue.some((item) => item.kind === "noteHold" && item.id === id)) this.enqueue({ kind: "noteHold", board: this.boardId, id });
    this.setNote(id, { text }, { useRev: false });
  }

  /**
   * Termina a edição do post-it atual.
   * Se era um post-it recém-criado e ficou vazio, apaga-o automaticamente.
   * Senão, manda o texto final, solta o post-it e registra uma única entrada na pilha de desfazer.
   */
  finishEditing(): void {
    const draft = this.editing;
    if (!draft) return;
    this.editing = null;
    const id = this.resolveId(draft.noteId);
    const note = this.notes.find((n) => n.id === id);
    if (!note) {
      this.emit();
      return;
    }
    if (draft.newlyCreated && draft.text.trim() === "") {
      this.removeNote(id, { recordUndo: false });
      return;
    }
    const unsent = draft.text !== draft.sentText;
    if (unsent) this.sendText(id, draft.text);
    this.dropNote(id);
    const expectedRev = note.rev + (unsent ? 1 : 0);
    if (draft.newlyCreated) {
      this.undo.push({ kind: "addNote", noteId: id, expectedRev });
    } else if (draft.text !== draft.prev.text) {
      this.undo.push({ kind: "editNote", noteId: id, expectedRev, prev: draft.prev }, note.rev);
    }
    this.emit();
  }

  /** Altera posição, cor ou texto de um post-it e enfileira `boardNoteSet` (coalescendo mudanças seguidas do mesmo post-it). */
  setNote(
    id: number,
    patch: { x?: number; y?: number; color?: NoteColor; text?: string },
    options: { useRev?: boolean; expectedRev?: number; recordUndoPrev?: NoteValues; fromUndo?: boolean } = {},
  ): boolean {
    if (!this.loaded || this.boardId === null) return false;
    const realId = this.resolveId(id);
    const note = this.notes.find((n) => n.id === realId);
    if (!note) return false;
    const me = this.deps.me();
    if (note.heldBy !== null && note.heldBy.id !== me.id) {
      this.deps.onNotice?.({ kind: "held", name: note.heldBy.name });
      return false;
    }
    const backup: BoardNote = { ...note, heldBy: note.heldBy ? { ...note.heldBy } : null };
    const nextPos =
      patch.x !== undefined || patch.y !== undefined ? clampNotePosition(patch.x ?? note.x, patch.y ?? note.y) : { x: note.x, y: note.y };
    const updated: BoardNote = {
      ...note,
      x: nextPos.x,
      y: nextPos.y,
      color: patch.color ?? note.color,
      text: patch.text ?? note.text,
    };
    this.notes = this.notes.map((n) => (n.id === realId ? updated : n));

    const rev = options.useRev ? (options.expectedRev ?? note.rev) : undefined;
    const ref = this.nextRef++;
    const item: QueuedItem = {
      kind: "noteSet",
      board: this.boardId,
      ref,
      id: realId,
      ...(rev !== undefined ? { rev } : {}),
      ...(patch.x !== undefined ? { x: nextPos.x } : {}),
      ...(patch.y !== undefined ? { y: nextPos.y } : {}),
      ...(patch.color !== undefined ? { color: patch.color } : {}),
      ...(patch.text !== undefined ? { text: patch.text } : {}),
    };

    // Junta na fila com outro `boardNoteSet` ainda não enviado do mesmo post-it (evita inundar o limite de 20/s).
    const coalesced = !options.fromUndo && this.coalesceNoteSet(item);
    if (!coalesced) {
      this.pending.set(ref, { ref, sentAt: null, kind: "setNote", noteId: realId, backup, fromUndo: options.fromUndo });
      this.enqueue(item);
    }

    if (options.recordUndoPrev) {
      const prev = options.recordUndoPrev;
      const actuallyChanged = prev.x !== updated.x || prev.y !== updated.y || prev.color !== updated.color || prev.text !== updated.text;
      if (actuallyChanged) {
        this.undo.push({ kind: "editNote", noteId: realId, expectedRev: note.rev + 1, prev }, note.rev);
      }
    }
    this.drainQueue();
    this.emit();
    return true;
  }

  /** Registra um arrasto completo como uma única ação na pilha de desfazer. */
  recordNoteMoveUndo(id: number, prev: NoteValues): void {
    const realId = this.resolveId(id);
    const note = this.notes.find((n) => n.id === realId);
    if (!note) return;
    if (prev.x === note.x && prev.y === note.y) return;
    this.undo.push({ kind: "editNote", noteId: realId, expectedRev: note.rev, prev }, note.rev);
    this.emit();
  }

  /** Apaga um post-it otimisticamente e enfileira `boardNoteRemove`. */
  removeNote(id: number, options: { recordUndo?: boolean; expectedRev?: number } = {}): boolean {
    if (!this.loaded || this.boardId === null) return false;
    const realId = this.resolveId(id);
    const note = this.notes.find((n) => n.id === realId);
    if (!note) return false;
    const me = this.deps.me();
    if (note.heldBy !== null && note.heldBy.id !== me.id) {
      this.deps.onNotice?.({ kind: "held", name: note.heldBy.name });
      return false;
    }
    if (this.editing?.noteId === realId) this.editing = null;
    const backup: BoardNote = { ...note, heldBy: note.heldBy ? { ...note.heldBy } : null };
    this.notes = this.notes.filter((n) => n.id !== realId);
    const ref = this.nextRef++;
    this.pending.set(ref, { ref, sentAt: null, kind: "removeNote", noteId: realId, backup });
    this.enqueue({
      kind: "noteRemove",
      board: this.boardId,
      ref,
      id: realId,
      rev: options.expectedRev ?? note.rev,
    });
    if (options.recordUndo !== false) {
      this.undo.push({
        kind: "removeNote",
        oldId: realId,
        note: { x: note.x, y: note.y, color: note.color, text: note.text },
      }, note.rev);
    }
    this.drainQueue();
    this.emit();
    return true;
  }

  /** Começa um novo traço à mão livre. */
  beginStroke(color: StrokeColor, x: number, y: number, size: StrokeSize = 2): boolean {
    if (!this.loaded || this.boardId === null) return false;
    if (color === ERASER && !this.strokes.some((stroke) => stroke.color !== ERASER)) return false;
    if (this.liveStroke) this.endStroke();
    const rx = Math.min(BOARD_SIZE.width, Math.max(0, Math.round(x)));
    const ry = Math.min(BOARD_SIZE.height, Math.max(0, Math.round(y)));
    this.liveStroke = {
      ref: this.nextRef++,
      tempId: --this.nextTempId,
      serverId: null,
      color,
      size,
      points: [rx, ry],
      pendingRaw: [rx, ry],
      sentPoints: 0,
      sentAllPoints: [],
      lastSentPoint: null,
    };
    this.emit();
    return true;
  }

  /** Acrescenta um ponto ao traço vivo; ao atingir 400 pontos, encerra e começa outro sozinho. */
  appendStrokePoint(x: number, y: number): void {
    const live = this.liveStroke;
    if (!live || !this.loaded || this.boardId === null) return;
    const rx = Math.min(BOARD_SIZE.width, Math.max(0, Math.round(x)));
    const ry = Math.min(BOARD_SIZE.height, Math.max(0, Math.round(y)));
    const lastX = live.points[live.points.length - 2];
    const lastY = live.points[live.points.length - 1];
    if (lastX === rx && lastY === ry) return;

    live.points.push(rx, ry);
    live.pendingRaw.push(rx, ry);

    // Se os pontos acumulados + já enviados alcançarem o teto de 400 pontos, fecha este traço e inicia o próximo a partir daqui.
    const approxTotal = live.sentPoints + Math.floor(live.pendingRaw.length / 2);
    if (approxTotal >= STROKE_POINTS_MAX) {
      const simplified = this.extractChunk(live, true);
      if (live.sentPoints + simplified.length / 2 >= STROKE_POINTS_MAX) {
        const room = Math.max(0, STROKE_POINTS_MAX - live.sentPoints);
        const take = simplified.slice(0, room * 2);
        const { color, size } = live;
        this.sendStrokeChunk(live, take, true);
        this.finalizeLiveToStatic(live);
        this.beginStroke(color, rx, ry, size);
        return;
      }
      // Ainda cabe depois da simplificação: recoloca o simplificado como pendente para não perder pontos.
      live.pendingRaw = simplified;
    }
    this.emit();
  }

  /** Envia o pedaço acumulado do traço vivo (chamado a cada 100 ms e ao soltar o ponteiro). */
  flushStrokeChunk(done = false): void {
    const live = this.liveStroke;
    if (!live || !this.loaded || this.boardId === null) return;
    const chunk = this.extractChunk(live, false);
    if (chunk.length === 0 && !done) return;
    if (chunk.length === 0 && done && live.sentPoints === 0) {
      // Nenhum ponto nunca foi enviado (só um clique inicial): manda o ponto inicial.
      const single = live.points.slice(0, 2);
      if (single.length === 2) this.sendStrokeChunk(live, single, true);
      return;
    }
    const room = Math.max(0, STROKE_POINTS_MAX - live.sentPoints);
    const clipped = chunk.slice(0, room * 2);
    if (clipped.length === 0 && !done) return;
    this.sendStrokeChunk(live, clipped, done);
  }

  /** Termina o traço vivo e registra na pilha de desfazer. */
  endStroke(): void {
    const live = this.liveStroke;
    if (!live) return;
    this.flushStrokeChunk(true);
    this.finalizeLiveToStatic(live);
    this.emit();
  }

  /** Tira um traço inteiro (ao desfazer). */
  removeStroke(id: number): boolean {
    if (!this.loaded || this.boardId === null) return false;
    const realId = this.resolveId(id);
    const stroke = this.strokes.find((s) => s.id === realId);
    if (!stroke) return false;
    const backup: BoardStroke = { ...stroke, points: [...stroke.points] };
    this.strokes = this.strokes.filter((s) => s.id !== realId);
    const ref = this.nextRef++;
    this.pending.set(ref, { ref, sentAt: null, kind: "erase", strokeId: realId, backup });
    this.enqueue({ kind: "erase", board: this.boardId, ref, id: realId });
    this.drainQueue();
    this.emit();
    return true;
  }

  /** Limpa o quadro inteiro (a confirmação fica na UI). */
  clear(): void {
    if (!this.loaded || this.boardId === null || !this.canClear) return;
    this.enqueue({ kind: "clear", board: this.boardId });
    this.drainQueue();
  }

  /** Desfaz a última ação própria (até 20 ações). */
  undoLast(): boolean {
    if (!this.loaded || this.boardId === null) return false;
    if (this.editing) this.finishEditing();
    const entry = this.undo.pop();
    if (!entry) return false;
    const ok = this.runUndoEntry(entry);
    this.emit();
    return ok;
  }

  /** Drena a fila respeitando <= 20 msg/s e ressincroniza se alguma ação enviada passar de 5 s sem `boardResult`. */
  tick(now: number = this.now()): void {
    this.drainQueue(now);
    if (!this.loaded || this.room === null) return;
    if (now - this.lastResyncAt < BOARD_RESULT_TIMEOUT_MS) return;
    for (const action of this.pending.values()) {
      if (action.sentAt !== null && now - action.sentAt >= BOARD_RESULT_TIMEOUT_MS) {
        this.requestResync();
        return;
      }
    }
  }

  /** Quando a próxima vaga na fila de 20/s abre (em ms a partir de `now`), ou null se a fila estiver vazia. */
  nextDrainDelay(now: number = this.now()): number | null {
    if (this.queue.length === 0) return null;
    this.pruneWindow(now);
    if (this.sentTimes.length < BOARD_CLIENT_RATE) return 0;
    return Math.max(1, this.sentTimes[0]! + 1_000 - now);
  }

  private runUndoEntry(entry: UndoEntry): boolean {
    if (this.boardId === null) return false;
    if (entry.kind === "addNote") {
      const id = this.resolveId(entry.noteId);
      const note = this.notes.find((n) => n.id === id);
      if (!note) {
        this.deps.onNotice?.({ kind: "changed" });
        return false;
      }
      return this.removeNote(id, { recordUndo: false, expectedRev: entry.expectedRev });
    }
    if (entry.kind === "editNote") {
      const id = this.resolveId(entry.noteId);
      const note = this.notes.find((n) => n.id === id);
      if (!note) {
        this.deps.onNotice?.({ kind: "changed" });
        return false;
      }
      return this.setNote(id, entry.prev, { useRev: true, expectedRev: entry.expectedRev, fromUndo: true });
    }
    if (entry.kind === "removeNote") {
      const tempId = this.addNote(entry.note.x, entry.note.y, entry.note.color, entry.note.text, { recordUndo: false });
      // Já aponta os passos anteriores para o post-it novo: um Ctrl+Z seguido não espera a resposta.
      if (tempId !== null) this.undo.remapNoteId(entry.oldId, tempId, 1);
      return tempId !== null;
    }
    const id = this.resolveId(entry.strokeId);
    if (!this.strokes.some((stroke) => stroke.id === id)) {
      this.deps.onNotice?.({ kind: "changed" });
      return false;
    }
    return this.removeStroke(id);
  }

  private extractChunk(live: LiveStroke, peekOnly: boolean): number[] {
    if (live.pendingRaw.length < 2) return [];
    const input = live.lastSentPoint ? [...live.lastSentPoint, ...live.pendingRaw] : [...live.pendingRaw];
    const simplified = simplifyPoints(input, 2);
    const chunk = live.lastSentPoint ? simplified.slice(2) : simplified;
    if (!peekOnly) live.pendingRaw = [];
    return chunk;
  }

  private sendStrokeChunk(live: LiveStroke, points: number[], done: boolean): void {
    if (this.boardId === null) return;
    if (points.length >= 2) {
      live.sentPoints += points.length / 2;
      live.sentAllPoints.push(...points);
      live.lastSentPoint = [points[points.length - 2]!, points[points.length - 1]!];
    }
    const existingPending = this.pending.get(live.ref);
    if (!existingPending) {
      this.pending.set(live.ref, {
        ref: live.ref,
        sentAt: null,
        kind: "stroke",
        tempId: live.tempId,
        serverId: live.serverId,
        done,
      });
    } else if (existingPending.kind === "stroke") {
      existingPending.done = existingPending.done || done;
    }
    // Coalesce com pedaço ainda na fila do mesmo ref!
    const queued = this.queue.find((q) => q.kind === "stroke" && q.ref === live.ref);
    if (queued && queued.kind === "stroke") {
      if (queued.points.length + points.length <= STROKE_POINTS_MAX * 2) {
        queued.points.push(...points);
        queued.done = queued.done || done;
        this.drainQueue();
        return;
      }
    }
    this.enqueue({ kind: "stroke", board: this.boardId, ref: live.ref, color: live.color, size: live.size, points, done });
    this.drainQueue();
  }

  private finalizeLiveToStatic(live: LiveStroke): void {
    this.liveStroke = null;
    if (live.points.length < 2) return;
    const id = live.serverId ?? live.tempId;
    const finalPoints = live.sentAllPoints.length >= 2 ? [...live.sentAllPoints] : simplifyPoints(live.points, 2);
    if (finalPoints.length < 2) return;
    const idx = this.strokes.findIndex((s) => s.id === id);
    if (idx >= 0) {
      this.strokes = this.strokes.map((s, i) => (i === idx ? { ...s, points: finalPoints } : s));
    } else {
      this.strokes = inOrder([...this.strokes, { id, color: live.color, size: live.size, points: finalPoints }]);
    }
    if (live.color === ERASER && !erasesAny({ ...live, points: finalPoints }, this.strokes)) {
      // Passou só no vazio: não ocupa espaço no quadro nem um passo do desfazer.
      this.removeStroke(id);
      return;
    }
    this.undo.push({ kind: "addStroke", strokeId: id });
  }

  private handleResult(ref: number, result: BoardOutcome, id?: number, rev?: number): void {
    const action = this.pending.get(ref);
    if (!action) return;

    // Para traços em andamento, só remove de `pending` quando `done` já foi enviado (ou se falhou).
    if (action.kind !== "stroke" || action.done || result !== "ok") {
      this.pending.delete(ref);
    } else {
      // Ainda em andamento: zera sentAt até o próximo pedaço sair.
      action.sentAt = null;
    }

    if (result === "ok") {
      if (action.kind === "addNote" && id !== undefined) {
        this.remapLocalNoteId(action.tempId, id, rev ?? 1);
        return;
      }
      if (action.kind === "setNote" && id !== undefined && rev !== undefined) {
        this.notes = this.notes.map((n) => (n.id === id ? { ...n, rev } : n));
        // O próximo da fila que confere a revisão segue esta, se entre as duas só houve mudança minha.
        const next = this.queue.find((q) => (q.kind === "noteSet" || q.kind === "noteRemove") && q.id === id && q.rev !== undefined);
        if (next && "rev" in next && (action.fromUndo || next.rev === rev - 1)) next.rev = rev;
        if (!action.fromUndo) this.undo.bumpTopNoteRev(id, rev);
        else if (!next) this.undo.updateTopNoteRev(id, rev);
        return;
      }
      if (action.kind === "stroke" && id !== undefined) {
        if (action.serverId === null) {
          action.serverId = id;
          this.ownStrokeIds.set(id, { ref, receivedPoints: 0 });
          this.remapLocalStrokeId(action.tempId, id);
        }
        return;
      }
      return;
    }

    // Recusado ("full", "changed", "held"): desfaz o estado otimista e avisa o usuário.
    if (action.kind === "addNote") {
      this.notes = this.notes.filter((n) => n.id !== action.tempId);
      this.noteKeys.delete(action.tempId);
      if (this.editing?.noteId === action.tempId) this.editing = null;
      this.dropQueueForId(action.tempId);
    } else if (action.kind === "setNote") {
      // Restaura o backup só se a nota ainda existe e o servidor não enviou versão mais nova depois.
      this.notes = this.notes.map((n) => (n.id === action.noteId && n.rev <= action.backup.rev ? action.backup : n));
      if (result === "held" && this.editing?.noteId === action.noteId) this.editing = null;
    } else if (action.kind === "removeNote") {
      const { backup } = action;
      // Sem `id` na resposta, o post-it já não existe no servidor.
      if (id !== undefined && backup && !this.notes.some((n) => n.id === backup.id)) this.notes = [...this.notes, backup];
      this.undo.forgetRemoval(action.noteId);
    } else if (action.kind === "stroke") {
      const targetId = action.serverId ?? action.tempId;
      if (action.serverId === null) {
        if (this.liveStroke?.ref === ref) this.liveStroke = null;
        this.strokes = this.strokes.filter((s) => s.id !== targetId);
        this.dropQueueForId(action.tempId);
      } else if (result === "full") {
        // O quadro encheu no meio do traço: o que ficou é o que o servidor guardou.
        if (this.liveStroke?.ref === ref) this.liveStroke = null;
        this.requestResync();
      }
    } else if (action.kind === "erase") {
      if (result !== "changed" && !this.strokes.some((s) => s.id === action.backup.id)) {
        this.strokes = inOrder([...this.strokes, action.backup]);
      }
    }

    if (result === "full") {
      this.deps.onNotice?.({ kind: "full" });
    } else if (result === "held") {
      const targetId = action.kind === "setNote" || action.kind === "removeNote" ? action.noteId : id;
      const holder = targetId !== undefined ? this.notes.find((n) => n.id === targetId)?.heldBy?.name : undefined;
      this.deps.onNotice?.(holder ? { kind: "held", name: holder } : { kind: "changed" });
    } else if (result === "changed") {
      this.deps.onNotice?.({ kind: "changed" });
    }
  }

  private remapLocalNoteId(tempId: number, realId: number, rev: number): void {
    this.idMap.set(tempId, realId);
    const stableKey = this.noteKeys.get(tempId) ?? tempId;
    this.noteKeys.set(realId, stableKey);
    this.notes = this.notes.map((n) => (n.id === tempId ? { ...n, id: realId, rev } : n));
    if (this.editing?.noteId === tempId) {
      this.editing = { ...this.editing, noteId: realId };
    }
    this.undo.remapNoteId(tempId, realId, rev);
    for (const item of this.queue) {
      if ((item.kind === "noteHold" || item.kind === "noteDrop" || item.kind === "noteSet" || item.kind === "noteRemove") && item.id === tempId) {
        item.id = realId;
      }
    }
    for (const pending of this.pending.values()) {
      if ((pending.kind === "setNote" || pending.kind === "removeNote") && pending.noteId === tempId) {
        pending.noteId = realId;
        if (pending.backup) pending.backup = { ...pending.backup, id: realId };
      }
    }
  }

  private remapLocalStrokeId(tempId: number, realId: number): void {
    this.idMap.set(tempId, realId);
    if (this.liveStroke?.tempId === tempId) this.liveStroke.serverId = realId;
    this.strokes = inOrder(this.strokes.map((s) => (s.id === tempId ? { ...s, id: realId } : s)));
    this.undo.remapStrokeId(tempId, realId);
    for (const item of this.queue) {
      if (item.kind === "erase" && item.id === tempId) item.id = realId;
    }
    for (const pending of this.pending.values()) {
      if (pending.kind === "erase" && pending.strokeId === tempId) {
        pending.strokeId = realId;
        pending.backup = { ...pending.backup, id: realId };
      }
    }
  }

  private resolveId(id: number): number {
    let cur = id;
    while (this.idMap.has(cur)) cur = this.idMap.get(cur)!;
    return cur;
  }

  private coalesceNoteSet(incoming: Extract<QueuedItem, { kind: "noteSet" }>): boolean {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const item = this.queue[i]!;
      if (item.kind !== "noteSet" || item.id !== incoming.id) continue;
      if (incoming.x !== undefined) item.x = incoming.x;
      if (incoming.y !== undefined) item.y = incoming.y;
      if (incoming.color !== undefined) item.color = incoming.color;
      if (incoming.text !== undefined) item.text = incoming.text;
      return true;
    }
    return false;
  }

  private dropQueueForId(tempId: number): void {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const item = this.queue[i]!;
      if (
        (item.kind === "noteHold" || item.kind === "noteDrop" || item.kind === "noteSet" || item.kind === "noteRemove" || item.kind === "erase") &&
        item.id === tempId
      ) {
        if ("ref" in item) this.pending.delete(item.ref);
        this.queue.splice(i, 1);
      }
    }
  }

  private hasPendingOrQueuedSetFor(noteId: number): boolean {
    for (const p of this.pending.values()) {
      if (p.kind === "setNote" && p.noteId === noteId) return true;
    }
    return this.queue.some((q) => q.kind === "noteSet" && q.id === noteId);
  }

  private pendingRemovalOf(noteId: number): Extract<PendingAction, { kind: "removeNote" }> | undefined {
    for (const p of this.pending.values()) if (p.kind === "removeNote" && p.noteId === noteId) return p;
    return undefined;
  }

  /** O que confere a revisão espera a resposta da mudança anterior do mesmo post-it: antes dela, o `rev` já nasceria velho. */
  private waitsForRev(item: QueuedItem): boolean {
    if ((item.kind !== "noteSet" && item.kind !== "noteRemove") || item.rev === undefined) return false;
    for (const p of this.pending.values()) {
      if (p.kind === "setNote" && p.noteId === item.id && p.ref !== item.ref && p.ref < item.ref) return true;
    }
    return false;
  }

  /** Ao fechar, o que ainda esperava vez (a posição final de um arrasto) sai na folga entre o limite do app e o do servidor. */
  private flushOnClose(): void {
    let room = CLOSE_FLUSH_MAX;
    for (const item of this.queue) {
      if (room === 0) break;
      if ("id" in item && item.id < 0) continue;
      if (!this.deps.send(this.toWire(item))) break;
      room--;
    }
  }

  private enqueue(item: QueuedItem): void {
    this.queue.push(item);
  }

  private pruneWindow(now: number): void {
    while (this.sentTimes.length > 0 && now - this.sentTimes[0]! >= 1_000) {
      this.sentTimes.shift();
    }
  }

  private drainQueue(now: number = this.now()): void {
    this.pruneWindow(now);
    let i = 0;
    while (i < this.queue.length && this.sentTimes.length < BOARD_CLIENT_RATE) {
      const item = this.queue[i]!;
      // Itens que ainda dependem de um tempId negativo esperam o id real do servidor chegar.
      if (
        (item.kind === "noteHold" || item.kind === "noteDrop" || item.kind === "noteSet" || item.kind === "noteRemove" || item.kind === "erase") &&
        item.id < 0
      ) {
        i++;
        continue;
      }
      if (this.waitsForRev(item)) {
        i++;
        continue;
      }
      const wire = this.toWire(item);
      if (!this.deps.send(wire)) return;
      this.queue.splice(i, 1);
      this.sentTimes.push(now);
      if ("ref" in item) {
        const pending = this.pending.get(item.ref);
        if (pending && pending.sentAt === null) pending.sentAt = now;
      }
    }
  }

  private toWire(item: QueuedItem): BoardClientMessage {
    switch (item.kind) {
      case "noteAdd":
        return { type: "boardNoteAdd", board: item.board, ref: item.ref, x: item.x, y: item.y, color: item.color, text: item.text };
      case "noteHold":
        return { type: "boardNoteHold", board: item.board, id: item.id };
      case "noteDrop":
        return { type: "boardNoteDrop", board: item.board, id: item.id };
      case "noteSet":
        return {
          type: "boardNoteSet",
          board: item.board,
          ref: item.ref,
          id: item.id,
          ...(item.rev !== undefined ? { rev: item.rev } : {}),
          ...(item.x !== undefined ? { x: item.x } : {}),
          ...(item.y !== undefined ? { y: item.y } : {}),
          ...(item.color !== undefined ? { color: item.color } : {}),
          ...(item.text !== undefined ? { text: item.text } : {}),
        };
      case "noteRemove":
        return {
          type: "boardNoteRemove",
          board: item.board,
          ref: item.ref,
          id: item.id,
          ...(item.rev !== undefined ? { rev: item.rev } : {}),
        };
      case "stroke":
        return { type: "boardStroke", board: item.board, ref: item.ref, color: item.color, size: item.size, points: item.points, done: item.done };
      case "erase":
        return { type: "boardErase", board: item.board, ref: item.ref, id: item.id };
      case "clear":
        return { type: "boardClear", board: item.board };
    }
  }

  private sendRaw(message: BoardClientMessage): void {
    const now = this.now();
    this.pruneWindow(now);
    if (this.deps.send(message)) {
      this.sentTimes.push(now);
    }
  }

  private clearTransient(): void {
    this.queue.length = 0;
    this.pending.clear();
    this.idMap.clear();
    this.ownStrokeIds.clear();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
