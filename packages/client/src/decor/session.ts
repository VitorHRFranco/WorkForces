import { FEATURE_DECOR, type ClientToServer, type MessageKey, type OfficeMap } from "@workforces/protocol";
import type { OfficeState } from "../office/office-state";
import { Draft } from "./draft";

type Person = { id: number; name: string };

/**
 * Decorar, do lado do app (#127): pede a vez, guarda o rascunho enquanto ela é da pessoa e o manda ao salvar. Uma pessoa por vez: quem
 * chega com alguém decorando espera ou assume. Uma queda curta não perde o rascunho.
 */
export class DecorSession {
  /** O rascunho em curso; null fora do modo de decorar. */
  draft: Draft | null = null;
  /** Quem está decorando agora, com a pergunta de assumir na tela. */
  takenBy: Person | null = null;
  /** O que foi salvo ainda espera a resposta do servidor. */
  saving = false;
  private asking = false;
  private readonly listeners = new Set<() => void>();
  private readonly off: (() => void)[];

  constructor(
    private readonly deps: {
      state: OfficeState;
      /** O mapa sem decoração. */
      map(): OfficeMap | null;
      /** False: não saiu (sem conexão). */
      send(message: Extract<ClientToServer, { type: `decor${string}` }>): boolean;
      onNotice(key: MessageKey, params?: { name: string }): void;
    },
  ) {
    const { state } = deps;
    this.off = [state.onDecorTurn((by) => this.onTurn(by)), state.onDecorUpdated((by) => this.onUpdated(by)), state.onDecorRefused((reason) => this.onRefused(reason))];
  }

  dispose(): void {
    for (const off of this.off) off();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }

  /** A pessoa pode decorar este escritório? */
  get allowed(): boolean {
    const { me, features, choosing } = this.deps.state;
    return me !== null && me.isAdmin && !choosing && features.includes(FEATURE_DECOR);
  }

  open(): void {
    if (this.draft || !this.allowed) return;
    this.asking = this.deps.send({ type: "decorOpen" });
  }

  /** Assume a vez de quem está decorando. */
  take(): void {
    this.takenBy = null;
    this.asking = this.deps.send({ type: "decorOpen", take: true });
    this.tell();
  }

  /** Deixa a outra pessoa terminar. */
  wait(): void {
    this.takenBy = null;
    this.asking = false;
    this.tell();
  }

  /** Sai sem salvar. */
  close(): void {
    this.deps.send({ type: "decorClose" });
    this.drop();
  }

  /** O modo acaba aqui, sem devolver a vez: ela já não é daqui, ou a conexão acabou. */
  drop(): void {
    this.draft = null;
    this.takenBy = null;
    this.saving = false;
    this.asking = false;
    this.tell();
  }

  save(): void {
    const { draft } = this;
    if (!draft?.ready || this.saving) return;
    if (!draft.changed) return this.close();
    this.saving = this.deps.send({ type: "decorSave", rev: draft.rev, pieces: draft.result() });
    if (!this.saving) this.deps.onNotice("decor.offline");
    this.tell();
  }

  /** Depois de um `welcome` novo: a vez caiu com a conexão, e a decoração pode ter mudado. */
  reconnected(): void {
    const { draft } = this;
    if (!draft) return;
    const { decor } = this.deps.state;
    if (!this.allowed) return this.end("decor.lostRole");
    if (decor.rev !== draft.rev) {
      const mine = this.saving && JSON.stringify(decor.pieces) === JSON.stringify(draft.result());
      return this.end(mine ? "decor.saved" : "decor.changed");
    }
    this.saving = false;
    this.asking = this.deps.send({ type: "decorOpen" });
    this.tell();
  }

  private end(key: MessageKey, params?: { name: string }): void {
    this.drop();
    this.deps.onNotice(key, params);
  }

  private onTurn(by: Person | null): void {
    const mine = by !== null && by.id === this.deps.state.me?.id;
    if (this.draft) {
      if (by === null) this.end("decor.lostRole");
      else if (!mine) this.end("decor.lostTurn", { name: by.name });
      return;
    }
    // A resposta chegou depois de a pessoa desistir.
    if (!this.asking) return void (mine && this.deps.send({ type: "decorClose" }));
    this.asking = false;
    const map = this.deps.map();
    if (mine && map) this.draft = new Draft(map, this.deps.state.decor);
    else this.takenBy = by;
    this.tell();
  }

  private onUpdated(by: Person): void {
    if (by.id !== this.deps.state.me?.id) this.deps.onNotice("decor.changedBy", { name: by.name });
    else this.end("decor.saved");
  }

  private onRefused(reason: "turn" | "rev" | "invalid"): void {
    if (!this.draft) return;
    this.saving = false;
    if (reason === "invalid") {
      this.deps.onNotice("decor.refused");
      return this.tell();
    }
    if (reason === "rev") this.deps.send({ type: "decorClose" });
    this.end("decor.changed");
  }
}
