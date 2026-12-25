import { SCREEN, type AppBridge, type ClientToServer, type ScreenEndReason, type ScreenPlace, type ScreenRefusal, type ScreenShare, type ServerToClient } from "@workforces/protocol";
import { ScreenLink } from "./link";
import { ScreenReceiver } from "./receiver";
import { captureScreen, ScreenSender, type FrameSource } from "./sender";
import { SoundSender } from "./sound";

const ANSWER_MS = 5_000;
const WATCH_RETRY_MS = 1_000;
/** Abrir a tela cheia pode piscar o foco da janela: só vale o que dura mais que isto. */
const AWAY_MS = 300;

/** Por que não começou: a recusa do servidor, a captura que falhou, ou a pessoa desistiu na escolha do sistema. */
export type StartFailure = ScreenRefusal | "capture" | "cancelled";

export interface ScreenDeps {
  bridge: AppBridge["screen"];
  send(message: Extract<ClientToServer, { type: `screen${string}` }>): boolean;
  isMe(userId: number): boolean;
  /** O compartilhamento acabou sem a pessoa pedir. */
  onEnded(reason: Exclude<ScreenEndReason, "stopped">, place: ScreenPlace, by: string | undefined): void;
  /** Onde a imagem é pintada: um só, que anda entre o painel pequeno e o ampliado sem perder o quadro de uma tela parada. */
  canvas: HTMLCanvasElement;
  /** A cópia da sua própria tela: direto da captura, sem passar pela internet. */
  copy: { element: HTMLElement; show(stream: MediaStream | null): void };
  /** A miniatura do primeiro quadro; null: não deu. */
  preview(frame: VideoFrame): string | null;
  /** Toca o som da tela a que você assiste. */
  sound: { play(seq: number, opus: Uint8Array): void; stop(): void };
  now?(): number;
  capture?(sound: boolean): Promise<FrameSource>;
  createSender?: typeof makeSender;
}

type SenderDeps = ConstructorParameters<typeof ScreenSender>[1] & { sendSound(data: Uint8Array): void; onFirst(frame: VideoFrame): void };

/** A imagem, com o som do computador se ele foi marcado. */
const makeSender = (source: FrameSource, deps: SenderDeps): Pick<ScreenSender, "setActive" | "tune" | "behind" | "stop"> => {
  const picture = new ScreenSender(source, deps);
  if (!source.sound) return picture;
  const sound = new SoundSender(source.sound, { send: deps.sendSound });
  return {
    setActive: (active) => {
      picture.setActive(active);
      sound.setActive(active);
    },
    // Os dois juntos cabem no que cada pessoa recebe.
    tune: (bitrate, keyFrame) => picture.tune(bitrate - SCREEN.soundBitrate, keyFrame),
    behind: () => picture.behind(),
    stop: () => {
      picture.stop();
      sound.stop();
    },
  };
};

/** A tela compartilhada no lugar onde você está (#118): a sua, ou a que você assiste. */
export class ScreenController {
  /** A tela no ar onde você está, sua ou de outra pessoa. */
  share: ScreenShare | null = null;
  /** Você pediu para assistir à tela de agora. Antes disso, nada chega. */
  watching = false;
  private mine: { id: number; place: ScreenPlace; bitrate: number; sourceId: string | null; sound: boolean; stream: MediaStream; sender: ReturnType<typeof makeSender> } | null = null;
  /** A cópia da sua tela: "auto" aparece sozinha, menos num espelho infinito; "on", a pessoa pediu; "off", ela desligou. */
  private copy: "auto" | "on" | "off" = "auto";
  private copying: MediaStream | null = null;
  private mirror = false;
  private mirrorAccepted = false;
  /** O app está sem o foco. */
  private away = false;
  private awayTimer: ReturnType<typeof setTimeout> | undefined;
  /** A troca de tela em andamento. */
  private changing: object | null = null;
  /** Conta sem recomeçar na troca de tela: quem assiste descarta um número menor que o último. */
  private soundSeq = 0;
  /** Muda a cada começo e a cada desistência: uma etapa atrasada de um começo velho não vale. */
  private attempt = 0;
  private starting = false;
  private answer: ((message: { id: number } | { reason: ScreenRefusal } | null) => void) | null = null;
  /** Assistindo agora: o servidor sabe, e a conexão está de pé. */
  private receiving: number | null = null;
  /** De qual tela é a imagem pintada agora. */
  private shown: number | null = null;
  private busy = false;
  private windowHidden = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly link: ScreenLink;
  private readonly receiver: ScreenReceiver;
  private readonly offStop: () => void;
  private readonly offMirror: () => void;
  readonly canvas: HTMLCanvasElement;
  readonly counts = { sent: 0, received: 0, drawn: 0, heard: 0 };

  constructor(private readonly deps: ScreenDeps) {
    this.canvas = deps.canvas;
    this.link = new ScreenLink(deps.bridge, {
      onPacket: ({ id, key, timeMs, data, sound }) => {
        if (id !== this.receiving) return;
        if (sound) {
          this.counts.heard++;
          return deps.sound.play(timeMs & 0xffff, data);
        }
        this.counts.received++;
        this.receiver.push(key, timeMs, data);
      },
      onBehind: () => this.mine?.sender.behind(),
    });
    this.receiver = new ScreenReceiver({
      draw: (frame) => this.draw(frame),
      onBroken: () => this.ask(),
    });
    this.offStop = deps.bridge.onStop((byPerson) => {
      const mine = this.mine;
      this.stop();
      if (mine && !byPerson) deps.onEnded("connection", mine.place, undefined);
    });
    this.offMirror = deps.bridge.onMirror((mirror) => {
      this.mirror = mirror;
      this.sync();
      this.changed();
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** A sua tela está no ar. */
  get sharing(): boolean {
    return this.mine !== null;
  }

  /** No ar, ou quase. */
  get live(): boolean {
    return this.mine !== null || this.starting;
  }

  /** O que você mostra agora; `sourceId` null: foi o sistema que perguntou. */
  get showing(): { sourceId: string | null; sound: boolean } | null {
    return this.mine;
  }

  /** Há uma tela de outra pessoa para ver. A sua ainda aparece aqui por um instante depois de você parar. */
  get others(): ScreenShare | null {
    return this.share !== null && !this.deps.isMe(this.share.userId) ? this.share : null;
  }

  /** De quem é a tela do quadro do canto: a sua, ou a de outra pessoa. */
  get tile(): { own: boolean; name: string; preview: string | undefined } | null {
    const own = this.mine !== null;
    const share = own ? (this.share?.id === this.mine!.id ? this.share : null) : this.others;
    return own || share ? { own, name: share?.name ?? "", preview: share?.preview } : null;
  }

  /** O quadro do canto: a miniatura com o convite, a imagem, ou o aviso do espelho infinito. */
  get view(): "invite" | "playing" | "mirror" | null {
    if (!this.mine) return this.others ? (this.watching ? "playing" : "invite") : null;
    if (this.copy === "off" || this.away || this.windowHidden) return "invite";
    if (!this.mirror || this.mirrorAccepted) return "playing";
    return this.copy === "on" ? "mirror" : "invite";
  }

  /** Onde está a imagem do quadro. */
  get picture(): HTMLElement {
    return this.mine ? this.deps.copy.element : this.canvas;
  }

  /** `sourceId` null: o sistema pergunta o que mostrar. Devolve null quando começou. */
  async start(place: ScreenPlace, sourceId: string | null, sound = false): Promise<StartFailure | null> {
    if (this.live) return "cancelled";
    if (this.others) return "busy";
    const attempt = ++this.attempt;
    this.starting = true;
    this.changed();
    let source: FrameSource | null = null;
    const fail = (why: StartFailure): StartFailure => {
      source?.stop();
      source?.sound?.stop();
      if (attempt !== this.attempt) {
        // Desistiu quando a captura já estava liberada: a faixa pode ter aberto depois do "Cancelar".
        if (source && !this.live) this.deps.bridge.sharing(null);
        return "cancelled";
      }
      this.starting = false;
      this.deps.bridge.sharing(null);
      this.sync();
      this.changed();
      return why;
    };
    try {
      if (!(await this.deps.bridge.choose(sourceId, sound))) return fail("capture");
      source = await (this.deps.capture ?? captureScreen)(sound);
    } catch {
      return fail(sourceId === null ? "cancelled" : "capture");
    }
    if (attempt !== this.attempt || !(await this.within(this.link.ready(), false))) return fail("connection");
    if (attempt !== this.attempt) return fail("cancelled");
    const answered = new Promise<{ id: number } | { reason: ScreenRefusal } | null>((resolve) => (this.answer = resolve));
    if (!this.deps.send({ type: "screenStart", place })) return fail("connection");
    const answer = await this.within(answered, null);
    this.answer = null;
    if (attempt !== this.attempt) {
      // Desistiu enquanto o servidor aceitava: a tela não pode ficar no ar sem ninguém.
      if (answer && "id" in answer) this.deps.send({ type: "screenStop", id: answer.id });
      return fail("cancelled");
    }
    if (!answer) return fail("connection");
    if ("reason" in answer) return fail(answer.reason);
    const { id } = answer;
    this.starting = false;
    this.copy = "auto";
    this.mirrorAccepted = false;
    this.mine = { id, place, bitrate: SCREEN.maxBitrate, sourceId, sound, stream: source.stream, sender: this.senderOf(id, source) };
    this.tellViewers();
    this.sync();
    this.changed();
    return null;
  }

  /** Troca o que você mostra, ou o som, sem sair do ar. Se não der, o de antes continua. */
  async change(sourceId: string | null, sound: boolean): Promise<StartFailure | null> {
    const { mine } = this;
    if (!mine || this.changing) return "cancelled";
    const change = (this.changing = {});
    let source: FrameSource | null = null;
    try {
      if (await this.deps.bridge.choose(sourceId, sound)) source = await (this.deps.capture ?? captureScreen)(sound);
    } catch {
      // Sem captura: tratado abaixo.
    }
    // Desistiu, ou o compartilhamento acabou no meio.
    if (this.changing !== change) {
      source?.stop();
      source?.sound?.stop();
      if (source && !this.live) this.deps.bridge.sharing(null);
      return "cancelled";
    }
    this.changing = null;
    if (!source) return sourceId === null ? "cancelled" : "capture";
    mine.sender.stop();
    mine.sender = this.senderOf(mine.id, source);
    mine.sender.tune(mine.bitrate, false);
    mine.sourceId = sourceId;
    mine.sound = sound;
    mine.stream = source.stream;
    if (this.copy !== "off") this.copy = "auto";
    this.mirrorAccepted = false;
    this.tellViewers();
    this.sync();
    this.changed();
    return null;
  }

  /** Fechou a janela no meio de um começo, que para, ou de uma troca, que deixa no ar o que estava. */
  cancel(): void {
    if (this.mine) this.changing = null;
    else this.stop();
  }

  /** Para o seu compartilhamento, também no meio de um começo. */
  stop(): void {
    if (!this.live) return;
    if (this.mine) this.deps.send({ type: "screenStop", id: this.mine.id });
    this.release();
  }

  /** Para a tela de outra pessoa: quem conduz a reunião, o dono e os admins. */
  stopOther(): void {
    if (this.others) this.deps.send({ type: "screenStop", id: this.others.id });
  }

  /** Assistir à tela de outra pessoa, ou ver a cópia da sua. */
  setWatching(watching: boolean): void {
    if (this.mine) this.copy = watching ? "on" : "off";
    else this.watching = watching;
    this.sync();
    this.changed();
  }

  /** Ver a cópia mesmo com o espelho infinito. */
  acceptMirror(): void {
    this.mirrorAccepted = true;
    this.sync();
    this.changed();
  }

  /** Fora do app, a cópia da sua tela para, para não gastar o computador; ela volta com ele. A tela de outra pessoa continua. */
  setFocused(focused: boolean): void {
    clearTimeout(this.awayTimer);
    const apply = (away: boolean) => {
      if (away === this.away) return;
      if (this.view === "mirror") this.copy = "auto";
      this.away = away;
      this.sync();
      this.changed();
    };
    if (focused) apply(false);
    else this.awayTimer = setTimeout(() => apply(true), AWAY_MS);
  }

  /** Ocupado (#106): a sua tela sai do ar, e a dos outros para de chegar. */
  setBusy(busy: boolean): void {
    this.busy = busy;
    if (busy) this.stop();
    this.sync();
  }

  /** Com o app minimizado ninguém vê a imagem: poupa a internet de quem hospeda. A sua tela continua no ar. */
  setWindowHidden(hidden: boolean): void {
    this.windowHidden = hidden;
    this.sync();
    this.changed();
  }

  apply(message: ServerToClient): void {
    if (message.type === "screenAccepted") {
      if (this.answer) this.answer({ id: message.id });
      // Chegou tarde: quem pediu já desistiu.
      else if (this.mine?.id !== message.id) this.deps.send({ type: "screenStop", id: message.id });
    } else if (message.type === "screenRefused") this.answer?.({ reason: message.reason });
    else if (message.type === "screenTune") {
      if (this.mine?.id !== message.id) return;
      this.mine.bitrate = message.bitrate;
      this.mine.sender.tune(message.bitrate, message.keyFrame);
    } else if (message.type === "screenEnded") {
      if (this.mine?.id !== message.id) return;
      const { place } = this.mine;
      this.release();
      if (message.reason !== "stopped") this.deps.onEnded(message.reason, place, message.by);
    } else if (message.type === "screenState") {
      if (message.share?.id !== this.share?.id) this.watching = false;
      this.share = message.share;
      this.tellViewers();
      this.sync();
      this.changed();
    }
  }

  /** A conexão com o escritório caiu, ou ele fechou. */
  disconnected(): void {
    const mine = this.mine;
    this.release();
    this.share = null;
    // O escritório que reinicia recomeça os números: a tela 1 de depois não é a de antes.
    this.shown = null;
    this.sync();
    this.changed();
    if (mine) this.deps.onEnded("connection", mine.place, undefined);
  }

  dispose(): void {
    this.release();
    this.share = null;
    this.sync();
    this.offStop();
    this.offMirror();
    clearTimeout(this.awayTimer);
    clearTimeout(this.retry);
    this.link.dispose();
    this.listeners.clear();
  }

  private release(): void {
    this.attempt++;
    this.answer?.(null);
    this.starting = false;
    this.changing = null;
    const mine = this.mine;
    this.mine = null;
    mine?.sender.stop();
    this.deps.bridge.sharing(null);
    this.sync();
    this.changed();
  }

  private senderOf(id: number, source: FrameSource): ReturnType<typeof makeSender> {
    return (this.deps.createSender ?? makeSender)(source, {
      send: (key, timeMs, data) => {
        this.counts.sent++;
        this.link.send({ id, key, timeMs, data });
      },
      sendSound: (data) => this.link.send({ id, key: false, sound: true, timeMs: this.soundSeq++, data }),
      onFirst: (frame) => {
        if (this.mine?.id !== id) return;
        const image = this.deps.preview(frame);
        if (image) this.deps.send({ type: "screenPreview", id, image });
      },
      onEnd: () => {
        if (this.mine?.id === id) this.stop();
      },
      now: this.deps.now ?? (() => performance.now()),
    });
  }

  private tellViewers(): void {
    if (!this.mine || this.share?.id !== this.mine.id) return;
    this.deps.bridge.sharing(this.share.viewers);
    this.mine.sender.setActive(this.share.viewers > 0);
  }

  /** Assiste ao que deve assistir, e só mantém a conexão com uso. */
  private sync(): void {
    const { others } = this;
    const copying = this.mine && this.view === "playing" ? this.mine.stream : null;
    if (copying !== this.copying) {
      this.copying = copying;
      this.deps.copy.show(copying);
    }
    const wanted = others && this.watching && !this.busy && !this.windowHidden ? others.id : null;
    if (wanted !== this.receiving) {
      if (this.receiving !== null && this.share?.id === this.receiving) this.deps.send({ type: "screenWatch", id: this.receiving, active: false });
      this.receiving = wanted;
      this.receiver.reset();
      this.deps.sound.stop();
      if (wanted !== null) {
        // A imagem da tela de antes não aparece com o nome da nova.
        if (wanted !== this.shown) this.canvas.width = 0;
        this.shown = wanted;
        this.link.start();
        this.ask();
      }
    }
    if (wanted === null && !this.live) this.link.stop();
  }

  /** Pede a imagem, de um quadro inteiro. Se o limite de mensagens por segundo segurou, tenta de novo: ela não pode ficar parada. */
  private ask(): void {
    clearTimeout(this.retry);
    if (this.receiving === null || this.deps.send({ type: "screenWatch", id: this.receiving, active: true })) return;
    this.retry = setTimeout(() => this.ask(), WATCH_RETRY_MS);
  }

  private draw(frame: VideoFrame): void {
    const { canvas } = this;
    if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
      canvas.width = frame.displayWidth;
      canvas.height = frame.displayHeight;
    }
    canvas.getContext("2d")?.drawImage(frame, 0, 0);
    this.counts.drawn++;
  }

  private within<T>(promise: Promise<T>, late: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    return Promise.race([promise, new Promise<T>((resolve) => (timer = setTimeout(() => resolve(late), ANSWER_MS)))]).finally(() => clearTimeout(timer));
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
