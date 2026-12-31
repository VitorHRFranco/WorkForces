import type { AgentState, AgentToServer, TerminalMouse } from "@workforces/protocol";
import type { MaskPattern } from "../masking/mask.js";
import { createHeadless, type Headless } from "../screen/headless.js";
import { MouseEncoder } from "../screen/mouse.js";
import { MaskCache, takeSnapshot, type Snapshot } from "../screen/snapshot.js";
import { ActivityTracker } from "./activity.js";
import { FrameDiffer } from "./differ.js";

export type MirrorMessage = Extract<AgentToServer, { type: "frame" | "status" }>;

/**
 * O ritmo de cada destino (#94): `minMs` é o menor intervalo entre dois quadros, e `settleMs` é quanto esperar a saída do
 * programa assentar, para não fotografar um desenho pela metade. Depois de uma pausa, a primeira mudança não espera o `minMs`.
 */
export interface Pace {
  readonly minMs: number;
  readonly settleMs: number;
}

export const PACE = {
  /** O painel do dono: canal local, sem rede. */
  owner: { minMs: 16, settleMs: 4 },
  /** O escritório, enquanto um colega liberado digita neste agente (#73). A espera também protege: ver `viewer`. */
  typist: { minMs: 33, settleMs: 20 },
  /**
   * O escritório com quem só assiste: menos envio para quem hospeda. A espera junta os pedaços de um segredo: se o começo
   * saísse sozinho, a máscara ainda não o reconheceria.
   */
  viewer: { minMs: 50, settleMs: 30 },
} as const satisfies Record<string, Pace>;

/** Um destino que recusou o quadro (fila cheia, sem conexão) é tentado de novo depois disto. */
const RETRY_MS = 100;
/** O máximo que um desenho sincronizado (CSI ?2026h) segura a tela, se o programa esquecer de terminá-lo. */
const SYNC_MAX_MS = 100;
/** De quanto em quanto se confere se o agente parou de trabalhar. */
const ACTIVITY_MS = 100;

export interface MirrorOptions {
  cols: number;
  rows: number;
  patterns: readonly MaskPattern[];
  /** Envia ao servidor; devolve false se a mensagem foi descartada. */
  send: (message: MirrorMessage) => boolean;
  /**
   * O servidor pode receber outra tela? false = ainda há quadros por sair (internet lenta): a foto espera, e a próxima
   * diferença sai contra a última tela que foi de fato.
   */
  ready?: () => boolean;
  /** Envia ao painel do app pelo canal local; devolve false se a mensagem foi descartada. */
  local?: (message: MirrorMessage) => boolean;
  now?: () => number;
  maxFrameBytes?: number;
  /** Chamada quando uma foto ou um envio falha; o espelho nunca lança. */
  onError?: (error: unknown) => void;
}

/** Um destino dos quadros, com o gerador, o ritmo e a pendência dele. */
interface Output {
  readonly differ: FrameDiffer;
  readonly send: (message: MirrorMessage) => boolean;
  readonly ready: () => boolean;
  pace: Pace;
  /** Alguém olha por este destino. */
  watched: boolean;
  /** Desde quando há mudança por mandar; null = a tela de lá está em dia. */
  changedAt: number | null;
  lastSentAt: number;
  /** Depois de uma recusa, não tenta antes desta hora. */
  retryAt: number;
}

/**
 * Caminho de espelhamento: recebe a saída do PTY, mantém a tela num headless e manda quadros mascarados a dois destinos,
 * cada um com o seu gerador e o seu ritmo: o servidor, só enquanto há visitantes, e o painel do app, só enquanto ele está
 * aberto. A foto sai assim que o headless termina de ler a escrita, e não num relógio fixo (#94). Nunca toca no caminho rápido.
 */
export class Mirror {
  private readonly headless: Headless;
  private readonly office: Output;
  private readonly panel: Output;
  private readonly outputs: readonly Output[];
  private readonly activity = new ActivityTracker();
  private readonly patterns: MaskPattern[];
  private readonly masks = new MaskCache();
  private readonly mice = new MouseEncoder();
  /** Um colega está liberado para digitar (#73), e para rolar. */
  private typist = false;
  private readonly now: () => number;
  /** Pedaços ainda na fila do headless: com algum, a tela está pela metade. */
  private parsing = 0;
  private lastWriteAt = Number.NEGATIVE_INFINITY;
  private stopped = false;
  private sendTimer: NodeJS.Timeout | null = null;
  private activityTimer: NodeJS.Timeout | null = null;

  constructor(private readonly options: MirrorOptions) {
    this.headless = createHeadless(options.cols, options.rows);
    const output = (send: Output["send"], pace: Pace, ready: Output["ready"] = () => true): Output => ({
      differ: new FrameDiffer(options.maxFrameBytes),
      send,
      ready,
      pace,
      watched: false,
      changedAt: 0,
      lastSentAt: Number.NEGATIVE_INFINITY,
      retryAt: Number.NEGATIVE_INFINITY,
    });
    this.office = output(options.send, PACE.viewer, options.ready);
    this.panel = output(options.local ?? (() => true), PACE.owner);
    this.outputs = [this.panel, this.office];
    this.patterns = [...options.patterns];
    this.now = options.now ?? (() => performance.now());
  }

  /** O programa no PTY pediu o bracketed paste (pelo que já passou pela tela espelhada). */
  bracketedPaste(): boolean {
    return this.headless.bracketedPaste();
  }

  /**
   * Quem pode digitar rolou ou clicou no painel (#170). Devolve o que escrever no PTY ("" = nada): se o programa não cuida do
   * mouse, quem rola é esta tela, e todos que olham veem a mesma.
   */
  mouse(mouse: TerminalMouse): string {
    const bytes = this.mice.bytes(mouse, this.headless.mouse());
    if (bytes === null) {
      if (mouse.kind === "wheel") this.scroll(() => this.headless.scrollBy(mouse.lines));
      else this.toEnd();
      return "";
    }
    if (bytes !== "") this.toEnd();
    return bytes;
  }

  /** Alguém digitou: como em todo terminal, a tela rolada volta ao fim. */
  typed(): void {
    this.toEnd();
  }

  /** Saída do PTY. */
  write(data: string): void {
    const now = this.now();
    this.activity.markChanged(now);
    this.lastWriteAt = now;
    this.markChanged(now);
    this.parsing++;
    // A foto sai já neste retorno, quando o prazo venceu: um timer a mais custaria outros ~16 ms no Windows.
    try {
      this.headless.write(data, () => {
        this.parsing--;
        this.flushDue();
      });
    } catch (error) {
      // O xterm recusa o pedaço com a fila dele cheia demais (50 MB): o retorno não vem.
      this.parsing--;
      this.options.onError?.(error);
    }
  }

  resize(cols: number, rows: number): void {
    this.headless.resize(cols, rows);
    this.markChanged();
    this.schedule();
  }

  setViewers(n: number): void {
    const before = this.office.watched;
    this.office.watched = n > 0;
    if (n > 0 && !before) this.restart(this.office);
  }

  /** O painel do app abriu ou fechou neste agente; ao abrir, o próximo quadro é um quadro-chave. */
  setLocalWatching(on: boolean): void {
    this.panel.watched = on && this.options.local !== undefined;
    if (this.panel.watched) this.restart(this.panel);
    else this.releaseScroll();
  }

  /** Um colega foi liberado para digitar (#73): o escritório passa ao ritmo de quem digita, e volta quando a permissão acaba. */
  setTypist(on: boolean): void {
    this.typist = on;
    this.office.pace = on ? PACE.typist : PACE.viewer;
    if (!on) this.releaseScroll();
    this.reschedule();
  }

  /** Padrões de máscara que chegaram depois (os extras do app); valem a partir da próxima foto. */
  addPatterns(patterns: readonly MaskPattern[]): void {
    this.patterns.push(...patterns);
    this.markChanged();
    this.schedule();
  }

  get state(): AgentState {
    return this.activity.state;
  }

  /** O programa diz no terminal se trabalha (#172): vale mais que a tela parada. */
  setBusy(on: boolean): void {
    this.activity.busy = on;
  }

  /** A conexão foi (re)aberta: o servidor não sabe nada desta tela até pedir de novo. */
  connectionOpened(): void {
    this.office.watched = false;
    this.office.differ.reset();
    this.options.send({ type: "status", state: this.activity.state });
  }

  start(): void {
    if (this.activityTimer) return;
    this.activityTimer = setInterval(() => this.pollActivity(), ACTIVITY_MS);
  }

  stop(): void {
    this.stopped = true;
    if (this.activityTimer) clearInterval(this.activityTimer);
    this.activityTimer = null;
    this.clearSendTimer();
    this.headless.dispose();
  }

  private pollActivity(): void {
    this.guard(() => {
      const state = this.activity.poll(this.now());
      if (!state) return;
      this.options.send({ type: "status", state });
      this.options.local?.({ type: "status", state });
    });
  }

  private scroll(run: () => void): void {
    const before = this.headless.back();
    run();
    if (this.headless.back() === before) return;
    this.markChanged();
    this.schedule();
  }

  private toEnd(): void {
    if (!this.stopped && this.headless.back() > 0) this.scroll(() => this.headless.scrollToEnd());
  }

  /** Sem ninguém com permissão olhando, não há quem desça a tela: ela volta ao fim, para quem só assiste não ficar no passado. */
  private releaseScroll(): void {
    if (!this.panel.watched && !this.typist) this.toEnd();
  }

  /** A tela mudou: vale para os dois destinos, também para o que ninguém olha agora (ele manda tudo ao ser aberto). */
  private markChanged(now = this.now()): void {
    for (const output of this.outputs) output.changedAt ??= now;
  }

  /** Alguém começou a olhar por este destino: a tela inteira sai logo, sem esperar o ritmo. */
  private restart(output: Output): void {
    output.differ.reset();
    output.changedAt = Number.NEGATIVE_INFINITY;
    output.lastSentAt = Number.NEGATIVE_INFINITY;
    output.retryAt = Number.NEGATIVE_INFINITY;
    this.reschedule();
  }

  private pending(): Output[] {
    return this.outputs.filter((output) => output.watched && output.changedAt !== null);
  }

  /** Quando o próximo quadro deste destino pode sair: a saída assentou (ou já esperou demais) e o intervalo mínimo passou. */
  private dueAt(output: Output): number {
    const { minMs, settleMs } = output.pace;
    const changedAt = output.changedAt ?? Number.POSITIVE_INFINITY;
    const settled = Math.min(this.lastWriteAt + settleMs, changedAt + Math.max(minMs, settleMs));
    const whole = this.headless.synchronized() ? Math.max(settled, changedAt + SYNC_MAX_MS) : settled;
    return Math.max(whole, output.lastSentAt + minMs, output.retryAt);
  }

  private schedule(): void {
    // Com um pedaço na fila, é o retorno dele que confere os prazos.
    if (this.stopped || this.sendTimer || this.parsing > 0) return;
    const pending = this.pending();
    if (pending.length === 0) return;
    const wait = Math.min(...pending.map((output) => this.dueAt(output))) - this.now();
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null;
      this.flushDue();
    }, Math.max(0, wait));
  }

  private reschedule(): void {
    this.clearSendTimer();
    this.schedule();
  }

  private clearSendTimer(): void {
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = null;
  }

  /**
   * O prazo venceu? Com pedaços ainda na fila, espera por eles até mais um intervalo: numa enxurrada a fila pode nunca
   * esvaziar, e a tela não pode parar por isso.
   */
  private isDue(output: Output, now: number): boolean {
    return this.dueAt(output) + (this.parsing > 0 ? output.pace.minMs : 0) <= now + 1;
  }

  /** Manda a tela a cada destino cujo prazo venceu (uma foto só para os dois) e marca a próxima conferência. */
  private flushDue(): void {
    if (this.stopped) return;
    this.guard(() => {
      const now = this.now();
      const ready = this.pending().filter((output) => {
        if (!this.isDue(output, now)) return false;
        if (output.ready()) return true;
        output.retryAt = now + output.pace.minMs;
        return false;
      });
      if (ready.length === 0) return;
      for (const output of ready) {
        // O que ainda está na fila não entra nesta foto: continua por mandar.
        output.changedAt = this.parsing > 0 ? now : null;
        output.lastSentAt = now;
      }
      const snapshot = takeSnapshot(this.headless.term, this.patterns, this.headless.isCursorVisible(), this.masks);
      for (const output of ready) this.emit(output, snapshot, now);
    });
    this.reschedule();
  }

  /** Manda os quadros a um destino; se ele recusar, a próxima foto vai como quadro-chave. */
  private emit(output: Output, snapshot: Snapshot, now: number): void {
    for (const frame of output.differ.next(snapshot)) {
      if (output.send({ type: "frame", ...frame })) continue;
      output.differ.reset();
      output.changedAt = now;
      output.retryAt = now + RETRY_MS;
      return;
    }
  }

  private guard(run: () => void): void {
    try {
      run();
    } catch (error) {
      this.options.onError?.(error);
    }
  }
}
