import type { NoteColor, PenColor } from "@workforces/protocol";

/** Quantas ações próprias cabem na pilha de desfazer (#119). */
export const UNDO_MAX = 20;

export interface NoteValues {
  x: number;
  y: number;
  color: NoteColor;
  text: string;
}

export interface StrokeValues {
  color: PenColor;
  points: number[];
}

export type UndoEntry =
  | { kind: "addNote"; noteId: number; expectedRev: number }
  | { kind: "editNote"; noteId: number; expectedRev: number; prev: NoteValues }
  | { kind: "removeNote"; oldId: number; note: NoteValues }
  | { kind: "addStroke"; strokeId: number }
  | { kind: "eraseStroke"; oldId: number; stroke: StrokeValues };

type NoteStep = Extract<UndoEntry, { kind: "addNote" | "editNote" }>;
const isNoteStep = (entry: UndoEntry, noteId: number): entry is NoteStep =>
  (entry.kind === "addNote" || entry.kind === "editNote") && entry.noteId === noteId;

/**
 * Pilha de desfazer das próprias ações no quadro (até 20 passos, até fechar ou trocar de quadro, #119).
 * Ao desfazer um apagar, reaponta os passos anteriores para o novo id devolvido pelo servidor.
 */
export class BoardUndo {
  private readonly stack: UndoEntry[] = [];

  get size(): number {
    return this.stack.length;
  }

  get canUndo(): boolean {
    return this.stack.length > 0;
  }

  /**
   * `currentRev`: a revisão do post-it antes desta ação. Se outra pessoa mexeu depois do meu passo anterior nele,
   * os passos antigos daquele post-it saem: desfazê-los apagaria o que ela fez.
   */
  push(entry: UndoEntry, currentRev?: number): void {
    const noteId = entry.kind === "editNote" ? entry.noteId : entry.kind === "removeNote" ? entry.oldId : null;
    if (currentRev !== undefined && noteId !== null) {
      const previous = this.topOf(noteId);
      if (previous && previous.expectedRev < currentRev) {
        for (let i = this.stack.length - 1; i >= 0; i--) if (isNoteStep(this.stack[i]!, noteId)) this.stack.splice(i, 1);
      }
    }
    this.stack.push(entry);
    while (this.stack.length > UNDO_MAX) this.stack.shift();
  }

  pop(): UndoEntry | null {
    return this.stack.pop() ?? null;
  }

  peek(): UndoEntry | null {
    return this.stack.at(-1) ?? null;
  }

  clear(): void {
    this.stack.length = 0;
  }

  /**
   * Atualiza todas as referências de um post-it para `newId` (ex.: após desfazer um apagar ou confirmar um id temporário).
   * Se `newRev` for informado, atualiza o `expectedRev` do passo mais recente que ainda aponta para esse post-it.
   */
  remapNoteId(oldId: number, newId: number, newRev?: number): void {
    for (const entry of this.stack) {
      if ((entry.kind === "addNote" || entry.kind === "editNote") && entry.noteId === oldId) {
        entry.noteId = newId;
      } else if (entry.kind === "removeNote" && entry.oldId === oldId) {
        entry.oldId = newId;
      }
    }
    if (newRev !== undefined) this.updateTopNoteRev(newId, newRev);
  }

  /**
   * Quando um desfazer próprio de edição de post-it tem sucesso no servidor, o `rev` sobe:
   * o passo anterior da própria pilha para esse mesmo post-it passa a esperar esse `newRev`.
   */
  updateTopNoteRev(noteId: number, newRev: number): void {
    const top = this.topOf(noteId);
    if (top) top.expectedRev = newRev;
  }

  /** Uma mudança minha foi aceita: o passo mais recente a acompanha, se ninguém mais mexeu entre os dois. */
  bumpTopNoteRev(noteId: number, newRev: number): void {
    const top = this.topOf(noteId);
    if (top && top.expectedRev === newRev - 1) top.expectedRev = newRev;
  }

  /** O servidor recusou apagar: não há o que desfazer. */
  forgetRemoval(noteId: number): void {
    const index = this.stack.findLastIndex((entry) => entry.kind === "removeNote" && entry.oldId === noteId);
    if (index >= 0) this.stack.splice(index, 1);
  }

  private topOf(noteId: number): NoteStep | undefined {
    return this.stack.findLast((entry): entry is NoteStep => isNoteStep(entry, noteId));
  }

  /** Atualiza todas as referências de um traço para `newId` (após desfazer um apagar ou confirmar um id temporário). */
  remapStrokeId(oldId: number, newId: number): void {
    for (const entry of this.stack) {
      if (entry.kind === "addStroke" && entry.strokeId === oldId) {
        entry.strokeId = newId;
      } else if (entry.kind === "eraseStroke" && entry.oldId === oldId) {
        entry.oldId = newId;
      }
    }
  }
}
