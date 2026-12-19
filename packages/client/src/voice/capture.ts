import { VOICE } from "@workforces/protocol";
import { createNoiseReducer, type NoiseReducer } from "./noise";
import { levelOf, VoiceGate } from "./timing";

/** Por que o microfone não abriu: não há nenhum, o sistema bloqueou, ou outro erro (em uso por outro programa, por exemplo). */
export type MicError = "none" | "blocked" | "failed";

const ENCODER: AudioEncoderConfig = {
  codec: "opus",
  sampleRate: VOICE.sampleRate,
  numberOfChannels: 1,
  bitrate: 24_000,
  opus: { frameDuration: VOICE.frameMs * 1000, application: "voip" } as OpusEncoderConfig,
};

export function micErrorOf(error: unknown): MicError {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === "NotFoundError" || name === "OverconstrainedError") return "none";
  return name === "NotAllowedError" || name === "SecurityError" ? "blocked" : "failed";
}

/**
 * O microfone escolhido; se ele não está mais ligado, o padrão do sistema. `fellBack` diz que trocou.
 * Sem a redução de ruído do navegador (a do app é o RNNoise, em `listen`): ela toma a voz sustentada por ruído e a abafa em uns 2 s (medido: 19 dB a menos).
 */
export async function openMic(micId: string | null): Promise<{ stream: MediaStream; fellBack: boolean }> {
  const ask = (deviceId?: string) =>
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
    });
  if (micId === null) return { stream: await ask(), fellBack: false };
  try {
    return { stream: await ask(micId), fellBack: false };
  } catch (error) {
    if (micErrorOf(error) !== "none") throw error;
    return { stream: await ask(), fellBack: true };
  }
}

export function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/** Entrega o som do microfone em quadros de 20 ms, com ou sem a redução de ruído. Devolve como parar de ouvir (o microfone é de quem o abriu). */
export async function listen(stream: MediaStream, noiseReduction: boolean, onFrame: (samples: Float32Array<ArrayBuffer>) => void): Promise<() => void> {
  const context = new AudioContext({ sampleRate: VOICE.sampleRate, latencyHint: "interactive" });
  let reducer: NoiseReducer | null = null;
  try {
    [reducer] = await Promise.all([noiseReduction ? createNoiseReducer(context) : null, context.audioWorklet.addModule("/voice/capture.js")]);
    const node = new AudioWorkletNode(context, "voice-capture", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
    node.port.onmessage = (event: MessageEvent<Float32Array<ArrayBuffer>>) => onFrame(event.data);
    const source = context.createMediaStreamSource(stream);
    if (reducer) source.connect(reducer.node).connect(node);
    else source.connect(node);
    // Reaberto sem um clique (o fone foi desligado no meio da conversa), o contexto pode nascer parado.
    if (context.state === "suspended") void context.resume().catch(() => {});
    return () => {
      node.port.onmessage = null;
      reducer?.destroy();
      void context.close().catch(() => {});
    };
  } catch (error) {
    reducer?.destroy();
    void context.close().catch(() => {});
    throw error;
  }
}

export interface CaptureHandlers {
  onPacket(opus: Uint8Array): void;
  /** O microfone sumiu (desconectado) ou o áudio falhou com ele aberto. */
  onLost(): void;
  /** O microfone escolhido não está mais ligado: abriu o padrão. */
  onFellBack(): void;
}

/** O microfone da conversa (#89). Fechado, ele está solto de verdade: a luz de microfone do sistema apaga. */
export class MicCapture {
  private session: { close(): void } | null = null;
  /** Cada abrir ou fechar é uma geração: um `getUserMedia` que responde depois de fechado solta o microfone. */
  private generation = 0;
  private sending = false;
  private gated = false;

  constructor(private readonly handlers: CaptureHandlers) {}

  get isOpen(): boolean {
    return this.session !== null;
  }

  /** `gated`: manda só quando há fala (o microfone aberto); sem isso, manda tudo (a tecla já diz quando). */
  setSending(sending: boolean, gated: boolean): void {
    this.sending = sending;
    this.gated = gated;
  }

  async open(micId: string | null, noiseReduction: boolean): Promise<void> {
    this.close();
    const generation = this.generation;
    const { stream, fellBack } = await openMic(micId);
    if (generation !== this.generation) return stopStream(stream);
    const gate = new VoiceGate();
    let timestamp = 0;
    const lost = () => {
      if (generation !== this.generation) return;
      this.close();
      this.handlers.onLost();
    };
    const encoder = new AudioEncoder({
      output: (chunk) => {
        if (generation !== this.generation || !this.sending) return;
        const opus = new Uint8Array(chunk.byteLength);
        chunk.copyTo(opus);
        this.handlers.onPacket(opus);
      },
      error: lost,
    });
    const onFrame = (samples: Float32Array<ArrayBuffer>) => {
      const speaking = gate.open(levelOf(samples));
      if (!this.sending || (this.gated && !speaking) || encoder.state !== "configured") return;
      const data = new AudioData({ format: "f32-planar", sampleRate: VOICE.sampleRate, numberOfFrames: samples.length, numberOfChannels: 1, timestamp, data: samples });
      timestamp += VOICE.frameMs * 1000;
      encoder.encode(data);
      data.close();
    };
    let stopListening = () => {};
    const close = () => {
      stopStream(stream);
      stopListening();
      if (encoder.state !== "closed") encoder.close();
    };
    try {
      encoder.configure(ENCODER);
      stopListening = await listen(stream, noiseReduction, onFrame);
    } catch (error) {
      close();
      throw error;
    }
    if (generation !== this.generation) return close();
    for (const track of stream.getTracks()) track.onended = lost;
    this.session = { close };
    if (fellBack) this.handlers.onFellBack();
  }

  close(): void {
    this.generation++;
    this.session?.close();
    this.session = null;
  }
}
