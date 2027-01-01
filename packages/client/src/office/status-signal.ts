import { FEATURE_STATUS, FEATURE_STATUS_NOTE, type PlayerStatus } from "@workforces/protocol";

/** Depois de 5 min sem mexer no app, quem está "available" vira "away" sozinho (#60). */
export const AWAY_AFTER_MS = 300_000;

/** O que a pessoa pode escolher: Ausente é passageiro, e só o app o põe, a partir de Disponível (#106). */
export type ChosenStatus = Exclude<PlayerStatus, "away">;

/**
 * Junta o status escolhido pela pessoa com a inatividade no app (#60).
 * Cada método devolve o novo status efetivo quando ele muda (ou null); não sabe nada de rede.
 */
export class StatusSignal {
  private _chosen: ChosenStatus = "available";
  private _effective: PlayerStatus = "available";
  private lastActivity: number;
  /** App minimizado ou fechado na bandeja (página oculta). */
  private isHidden = false;

  constructor(now: number) {
    this.lastActivity = now;
  }

  get chosen(): ChosenStatus {
    return this._chosen;
  }

  get effective(): PlayerStatus {
    return this._effective;
  }

  /** A pessoa trocou o status à mão: conta como atividade agora. */
  choose(status: ChosenStatus, now: number): PlayerStatus | null {
    this._chosen = status;
    this.lastActivity = now;
    return this.update(now);
  }

  /** Tecla, clique, movimento do mouse ou rolagem no documento. */
  activity(now: number): PlayerStatus | null {
    this.lastActivity = now;
    return this.update(now);
  }

  /**
   * O app sumiu da tela (minimizado ou fechado na bandeja) ou voltou. Sumir vira "away" na hora, sem esperar os 5 min
   * (o timer de uma página oculta atrasa); voltar conta como atividade.
   */
  hidden(flag: boolean, now: number): PlayerStatus | null {
    this.isHidden = flag;
    if (!flag) this.lastActivity = now;
    return this.update(now);
  }

  /** Chamado a cada segundo: vira "away" quando passa de 5 min parado estando "available". */
  tick(now: number): PlayerStatus | null {
    return this.update(now);
  }

  private update(now: number): PlayerStatus | null {
    const idle = now - this.lastActivity >= AWAY_AFTER_MS;
    const next: PlayerStatus = this._chosen === "available" && (idle || this.isHidden) ? "away" : this._chosen;
    if (next === this._effective) return null;
    this._effective = next;
    return next;
  }
}

/**
 * Ao reconectar (novo `welcome`), devolve o status a reenviar quando o que o servidor guarda para você (`serverStatus`,
 * ausente = "available") difere do seu. Inclui "available": se o servidor não percebeu a queda, ele ainda guarda o
 * status antigo (#60). `focusing`: um dos lados está em foco (#177), e o servidor pode ter outro horário ou nenhum.
 */
export function statusToResend(
  signal: Pick<StatusSignal, "effective">,
  features: readonly string[],
  serverStatus: PlayerStatus | undefined,
  focusing = false,
): PlayerStatus | null {
  if (!features.includes(FEATURE_STATUS) || (!focusing && signal.effective === (serverStatus ?? "available"))) return null;
  return signal.effective;
}

/**
 * Ao reconectar, o recado a reenviar (#77): o servidor esquece o recado de quem sai, e pode ainda ter um antigo se não
 * percebeu a queda. `{ note }` quando o seu difere do que ele guarda (ausente = sem recado); null quando não há o que mandar.
 */
export function noteToResend(mine: string | null, features: readonly string[], serverNote: string | undefined): { note: string | null } | null {
  if (!features.includes(FEATURE_STATUS_NOTE) || mine === (serverNote ?? null)) return null;
  return { note: mine };
}

/**
 * O recado que é seu (#77), para reenviar ao reconectar. No primeiro `welcome` da página, adota o que o servidor ainda
 * guarda (o app reaberto antes de o servidor notar a saída): reenviar null apagaria um recado que a pessoa não apagou.
 * Depois, segue a escolha da pessoa e o eco do servidor.
 */
export class NoteKeeper {
  private _note: string | null = null;
  private seen = false;

  get note(): string | null {
    return this._note;
  }

  choose(note: string | null): void {
    this._note = note;
  }

  /** O servidor confirmou o seu recado (`playerStatusNote` com o seu id). */
  heard(note: string | null): void {
    this._note = note;
  }

  /** Um `welcome` chegou: o recado a reenviar, ou null. */
  welcome(features: readonly string[], serverNote: string | undefined): { note: string | null } | null {
    if (!this.seen) {
      this.seen = true;
      this._note = serverNote ?? null;
      return null;
    }
    return noteToResend(this._note, features, serverNote);
  }
}

/** Intervalo mínimo entre dois envios de status: o servidor aceita 2 por segundo e descarta o resto sem avisar (#60). */
export const STATUS_SEND_GAP_MS = 500;

/**
 * Manda o status ao servidor sem passar do limite dele. Um status que chega antes do intervalo espera e sai depois; se
 * vierem vários nesse meio tempo, sai só o último. Sem isso, três cliques rápidos no menu perdiam o último no servidor, e
 * os outros viam um status diferente do seu.
 */
export class StatusSender<T = PlayerStatus> {
  private lastSent = Number.NEGATIVE_INFINITY;
  /** Embrulhado: o recado (#77) usa este mesmo envio, e null ali é um valor (apagar), não "nada guardado". */
  private pending: { value: T } | null = null;

  constructor(private readonly send: (value: T) => void) {}

  /** Manda agora (devolve null) ou guarda para depois (devolve em quantos ms chamar `flush`). */
  push(value: T, now: number): number | null {
    const wait = this.lastSent + STATUS_SEND_GAP_MS - now;
    if (wait <= 0 && this.pending === null) {
      this.lastSent = now;
      this.send(value);
      return null;
    }
    this.pending = { value };
    return Math.max(0, wait);
  }

  /** Manda o valor guardado, se houver. */
  flush(now: number): void {
    if (this.pending === null) return;
    const { value } = this.pending;
    this.pending = null;
    this.lastSent = now;
    this.send(value);
  }
}
