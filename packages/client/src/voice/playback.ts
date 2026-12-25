import { VOICE } from "@workforces/protocol";
import { Playout } from "./timing";

/** O volume muda em rampa curta: andando, um degrau a cada passo estalaria. */
const RAMP_S = 0.03;

interface Speaker {
  playout: Playout;
  decoder: AudioDecoder;
  gain: GainNode;
}

type SinkContext = AudioContext & { setSinkId?(id: string): Promise<void> };

/** Toca a voz dos outros (#89), cada pessoa com o próprio volume. Um contexto de áudio só para isso, na saída escolhida. */
export class VoicePlayback {
  private context: SinkContext | null = null;
  private master: GainNode | null = null;
  private readonly speakers = new Map<number, Speaker>();
  private volume = 1;
  private outputId: string | null = null;
  /** A troca de saída em andamento. */
  private switching: Promise<void> = Promise.resolve();
  /** O som mais alto tocado desde o último `clearPeak`, para os testes. */
  private loudest = 0;

  play(playerId: number, seq: number, opus: Uint8Array, gain: number, channels: 1 | 2 = 1): void {
    const context = this.ensureContext();
    const speaker = this.speakers.get(playerId) ?? this.addSpeaker(context, playerId, channels);
    if (!speaker.playout.accept(seq, performance.now())) return;
    speaker.gain.gain.setTargetAtTime(gain, context.currentTime, RAMP_S);
    if (speaker.decoder.state !== "configured") return this.remove(playerId);
    speaker.decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: 0, data: opus }));
  }

  /** Para de tocar a pessoa (saiu, ou foi silenciada). */
  remove(playerId: number): void {
    const speaker = this.speakers.get(playerId);
    if (!speaker) return;
    this.speakers.delete(playerId);
    if (speaker.decoder.state !== "closed") speaker.decoder.close();
    speaker.gain.disconnect();
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.master) this.master.gain.value = volume;
  }

  /** Null (ou um aparelho que não está mais ligado) = a saída padrão do sistema. */
  setOutput(outputId: string | null): void {
    this.outputId = outputId;
    const context = this.context;
    if (!context?.setSinkId) return;
    this.switching = context.setSinkId(outputId ?? "").catch(() => context.setSinkId?.("").catch(() => {}));
  }

  /** Um aparelho foi ligado ou desligado: a saída escolhida pode ter voltado, ou sumido. */
  devicesChanged(): void {
    if (this.outputId !== null) this.setOutput(this.outputId);
  }

  /** Dois toques curtos na saída escolhida, para a pessoa saber se é a certa. */
  async test(): Promise<void> {
    const context = this.ensureContext();
    await this.switching;
    if (context !== this.context) return;
    for (const [index, frequency] of [523, 784].entries()) {
      const at = context.currentTime + 0.05 + index * 0.18;
      const tone = context.createOscillator();
      const envelope = context.createGain();
      tone.frequency.value = frequency;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(0.25, at + 0.02);
      envelope.gain.linearRampToValueAtTime(0, at + 0.16);
      tone.connect(envelope).connect(this.master!);
      tone.start(at);
      tone.stop(at + 0.17);
    }
  }

  /** Cala tudo agora, inclusive o que já estava na fila (headset mutado, saída do escritório). */
  stop(): void {
    for (const id of [...this.speakers.keys()]) this.remove(id);
  }

  close(): void {
    this.stop();
    void this.context?.close().catch(() => {});
    this.context = null;
    this.master = null;
  }

  peak(): number {
    return this.loudest;
  }

  clearPeak(): void {
    this.loudest = 0;
  }

  private ensureContext(): SinkContext {
    if (!this.context) {
      this.context = new AudioContext({ sampleRate: VOICE.sampleRate, latencyHint: "interactive" });
      this.master = this.context.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.context.destination);
      if (this.outputId !== null) this.setOutput(this.outputId);
    }
    if (this.context.state === "suspended") void this.context.resume().catch(() => {});
    return this.context;
  }

  private addSpeaker(context: SinkContext, playerId: number, channels: 1 | 2): Speaker {
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(this.master!);
    const playout = new Playout();
    const decoder = new AudioDecoder({
      output: (data) => {
        if (this.speakers.get(playerId)?.decoder !== decoder) return data.close();
        const buffer = context.createBuffer(data.numberOfChannels, data.numberOfFrames, data.sampleRate);
        for (let plane = 0; plane < data.numberOfChannels; plane++) data.copyTo(buffer.getChannelData(plane), { planeIndex: plane, format: "f32-planar" });
        const samples = buffer.getChannelData(0);
        data.close();
        const at = playout.schedule(context.currentTime, buffer.duration);
        if (at === null) return;
        for (const sample of samples) this.loudest = Math.max(this.loudest, Math.abs(sample) * gain.gain.value * this.volume);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(gain);
        source.start(at);
      },
      // Pacote estragado: esquece a pessoa, e o próximo pacote dela recomeça com outro decodificador.
      error: () => {
        if (this.speakers.get(playerId)?.decoder === decoder) this.remove(playerId);
      },
    });
    decoder.configure({ codec: "opus", sampleRate: VOICE.sampleRate, numberOfChannels: channels });
    const speaker = { playout, decoder, gain };
    this.speakers.set(playerId, speaker);
    return speaker;
  }
}
