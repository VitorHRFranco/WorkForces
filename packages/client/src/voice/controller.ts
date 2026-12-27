import { DEFAULT_VOICE_PREFS, type VoicePrefs, type VoiceState } from "@workforces/protocol";
import { micErrorOf, type MicError } from "./capture";

/** O microfone fica aberto por isto depois da última fala no apertar para falar: a próxima não perde a primeira sílaba. */
export const PTT_IDLE_MS = 30_000;
/** Sem pacote por mais que isto, a pessoa parou de falar. */
export const SPEAKING_MS = 250;
/** Microfone que cai duas vezes neste tempo não reabre sozinho: um aparelho com defeito ficaria abrindo e fechando. */
const LOST_AGAIN_MS = 5_000;

/** O som da tela compartilhada (#118) toca como mais uma pessoa: nenhuma tem o número 0. */
const SCREEN_SPEAKER = 0;

export interface VoiceDeps {
  mic: { readonly isOpen: boolean; open(micId: string | null, noiseReduction: boolean): Promise<void>; close(): void; setSending(sending: boolean, gated: boolean): void };
  playback: {
    play(playerId: number, seq: number, opus: Uint8Array, gain: number, channels?: 1 | 2): void;
    remove(playerId: number): void;
    stop(): void;
    setVolume(volume: number): void;
    setOutput(outputId: string | null): void;
  };
  link: { start(): void; stop(): void; send(opus: Uint8Array): boolean };
  /** Conta ao servidor o headset e o microfone; false se não saiu (tenta de novo no `tick`). */
  sendState(state: VoiceState): boolean;
  /** O volume da voz da pessoa pela distância de agora. */
  gainOf(playerId: number): number;
  savePrefs(prefs: VoicePrefs): void;
  now(): number;
}

/** As regras da conversa por voz (#89): quando o microfone abre, quando transmite e quem se ouve. Não sabe de tela nem de áudio. */
export class VoiceController {
  prefs: VoicePrefs = DEFAULT_VOICE_PREFS;
  /** Por que o microfone não abriu, até a próxima tentativa. */
  error: MicError | null = null;
  /** No modo aberto, começa mutado a cada entrada no escritório. */
  private micMuted = false;
  private available = false;
  /** Modo Ocupado (#106): nada toca nem sai, sem mexer nas preferências nem no mudo do microfone. */
  private busy = false;
  private keyDown = false;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private opening = false;
  /** O teste das Configurações está ouvindo o microfone: nada sai enquanto isso. */
  private testing = false;
  private lostAt = Number.NEGATIVE_INFINITY;
  private reported: string | null = null;
  private readonly silenced = new Set<number>();
  private readonly heardAt = new Map<number, number>();
  private sentAt = Number.NEGATIVE_INFINITY;
  private speakingKey = "false|";
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: VoiceDeps) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** O microfone está desmutado: no modo aberto, transmite; no apertar para falar, a tecla vale. */
  get micOn(): boolean {
    return this.hearing && !this.micMuted;
  }

  private get hearing(): boolean {
    return this.prefs.hearing && !this.busy;
  }

  get state(): VoiceState {
    return { hearing: this.hearing, mic: this.micOn };
  }

  /** Sua voz está saindo agora. */
  get talking(): boolean {
    return this.deps.now() - this.sentAt < SPEAKING_MS;
  }

  isSpeaking(playerId: number): boolean {
    return this.deps.now() - (this.heardAt.get(playerId) ?? Number.NEGATIVE_INFINITY) < SPEAKING_MS;
  }

  /** A pessoa está ouvindo a voz de alguém agora: a música do lounge abaixa (#125). */
  get hearingSomeone(): boolean {
    return [...this.heardAt.keys()].some((id) => this.isSpeaking(id));
  }

  isSilenced(playerId: number): boolean {
    return this.silenced.has(playerId);
  }

  /** Entrou (ou voltou) ao escritório, num servidor com voz. */
  enter(): void {
    this.available = true;
    // No apertar para falar, quem se mutou continua mutado depois de uma queda da conexão.
    if (this.prefs.mode === "open") this.micMuted = true;
    this.keyDown = false;
    this.reported = null;
    this.deps.link.start();
    this.refresh();
  }

  /** Saiu, ou a conexão caiu: nada transmite nem toca. */
  leave(): void {
    if (!this.available) return;
    this.available = false;
    this.keyDown = false;
    this.deps.link.stop();
    this.deps.playback.stop();
    this.heardAt.clear();
    this.refresh();
  }

  /** As preferências lidas do computador, ao abrir a página. */
  load(prefs: VoicePrefs): void {
    this.apply(prefs);
  }

  setPrefs(change: Partial<VoicePrefs>): void {
    this.apply({ ...this.prefs, ...change });
    this.deps.savePrefs(this.prefs);
  }

  /** O botão do headset. */
  toggleHearing(): void {
    this.setPrefs({ hearing: !this.prefs.hearing });
  }

  /** O botão do microfone. Com o headset mutado, ele desmuta os dois: falar sem ouvir não é conversa. */
  toggleMic(): void {
    this.error = null;
    if (!this.prefs.hearing) {
      this.micMuted = false;
      return this.setPrefs({ hearing: true });
    }
    this.micMuted = !this.micMuted;
    this.refresh();
  }

  /** Entrou ou saiu do modo Ocupado (#106): ao sair, a voz volta como estava. */
  setBusy(busy: boolean): void {
    if (this.busy === busy) return;
    this.busy = busy;
    if (busy) this.silence();
    this.refresh();
  }

  /** O teste do microfone, nas Configurações, começou ou acabou. */
  setTesting(testing: boolean): void {
    this.testing = testing;
    this.refresh();
  }

  press(): void {
    if (this.prefs.mode !== "ptt" || !this.micOn || !this.available || this.keyDown) return;
    this.keyDown = true;
    this.error = null;
    this.refresh();
  }

  release(): void {
    if (!this.keyDown) return;
    this.keyDown = false;
    this.refresh();
  }

  toggleSilence(playerId: number): void {
    if (!this.silenced.delete(playerId)) {
      this.silenced.add(playerId);
      this.left(playerId);
    }
    this.notify();
  }

  /** Um pacote do microfone, já comprimido. */
  packet(opus: Uint8Array): void {
    if (!this.transmitting || !this.deps.link.send(opus)) return;
    this.sentAt = this.deps.now();
    this.checkSpeaking();
  }

  heard(playerId: number, seq: number, opus: Uint8Array): void {
    if (!this.available || !this.hearing || this.silenced.has(playerId)) return;
    const gain = this.deps.gainOf(playerId);
    this.deps.playback.play(playerId, seq, opus, gain);
    if (gain <= 0) return;
    this.heardAt.set(playerId, this.deps.now());
    this.checkSpeaking();
  }

  /** O som da tela a que você assiste (#118): segue o headset, o volume e a saída da voz. */
  playScreen(seq: number, opus: Uint8Array): void {
    if (this.available && this.hearing) this.deps.playback.play(SCREEN_SPEAKER, seq, opus, 1, 2);
  }

  stopScreen(): void {
    this.deps.playback.remove(SCREEN_SPEAKER);
  }

  /** A pessoa saiu do escritório. */
  left(playerId: number): void {
    this.heardAt.delete(playerId);
    this.deps.playback.remove(playerId);
  }

  /** O microfone sumiu: tenta de novo (o escolhido ou o padrão); se não há nenhum, fica o aviso. */
  micLost(): void {
    const again = this.deps.now() - this.lostAt < LOST_AGAIN_MS;
    this.lostAt = this.deps.now();
    if (again) this.micFailed("failed");
    this.refresh();
  }

  /** Chamado a cada 100 ms: apaga o "falando" de quem parou e repete o estado que não saiu. */
  tick(): void {
    this.report();
    this.checkSpeaking();
  }

  dispose(): void {
    this.listeners.clear();
    this.leave();
    clearTimeout(this.idleTimer);
    this.deps.mic.close();
  }

  private get transmitting(): boolean {
    return this.available && !this.testing && this.micOn && (this.prefs.mode === "open" || this.keyDown);
  }

  private apply(next: VoicePrefs): void {
    const before = this.prefs;
    this.prefs = next;
    if (next.mode !== before.mode) {
      this.micMuted = next.mode === "open";
      this.keyDown = false;
    }
    if (next.micId !== before.micId) this.error = null;
    // O microfone aberto fecha, e o `refresh` abaixo o reabre com a escolha nova.
    if (next.micId !== before.micId || next.noiseReduction !== before.noiseReduction) this.deps.mic.close();
    if (!next.hearing) this.silence();
    this.deps.playback.setVolume(next.volume);
    if (next.outputId !== before.outputId) this.deps.playback.setOutput(next.outputId);
    this.refresh();
  }

  /** Para o que toca e solta a tecla de falar. */
  private silence(): void {
    this.keyDown = false;
    this.deps.playback.stop();
    this.heardAt.clear();
  }

  /** Leva o microfone ao que o estado de agora pede. */
  private refresh(): void {
    const transmitting = this.transmitting;
    this.deps.mic.setSending(transmitting, this.prefs.mode === "open");
    clearTimeout(this.idleTimer);
    if (!this.available || !this.micOn) this.deps.mic.close();
    else if (transmitting) void this.openMic();
    else this.idleTimer = setTimeout(() => this.deps.mic.close(), PTT_IDLE_MS);
    this.report();
    this.notify();
  }

  private async openMic(): Promise<void> {
    if (this.deps.mic.isOpen || this.opening) return;
    this.opening = true;
    const micId = this.prefs.micId;
    try {
      await this.deps.mic.open(micId, this.prefs.noiseReduction);
    } catch (error) {
      // Trocou de microfone enquanto este falhava: o `refresh` abaixo abre o novo.
      if (this.prefs.micId === micId) {
        this.micFailed(micErrorOf(error));
      }
    } finally {
      this.opening = false;
    }
    // Enquanto abria, a pessoa pode ter mutado, soltado a tecla ou trocado de microfone.
    this.refresh();
  }

  /** Sem microfone não há o que transmitir: no modo aberto ele volta a mutado, e o próximo clique tenta de novo. */
  private micFailed(error: MicError): void {
    this.error = error;
    if (this.prefs.mode === "open") this.micMuted = true;
    this.keyDown = false;
  }

  private report(): void {
    if (!this.available) return;
    const key = JSON.stringify(this.state);
    if (key !== this.reported && this.deps.sendState(this.state)) this.reported = key;
  }

  private checkSpeaking(): void {
    for (const id of [...this.heardAt.keys()]) if (!this.isSpeaking(id)) this.heardAt.delete(id);
    const key = `${this.talking}|${[...this.heardAt.keys()].join()}`;
    if (key === this.speakingKey) return;
    this.speakingKey = key;
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
