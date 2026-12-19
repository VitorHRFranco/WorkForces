import simdUrl from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";
import wasmUrl from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import workletUrl from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url";

let binary: Promise<ArrayBuffer> | null = null;

/** Lê o RNNoise uma vez. Compila aqui só para conferir: na thread de áudio, uma falha deixaria a pessoa muda sem aviso. */
async function loadBinary(): Promise<ArrayBuffer> {
  const { loadRnnoise } = await import("@sapphi-red/web-noise-suppressor");
  const bytes = await loadRnnoise({ url: wasmUrl, simdUrl });
  await WebAssembly.compile(bytes);
  return bytes;
}

export interface NoiseReducer {
  node: AudioNode;
  destroy(): void;
}

/** A redução de ruído (#89), pelo RNNoise, na thread de áudio. Null = não carregou: a conversa segue sem ela. */
export async function createNoiseReducer(context: AudioContext): Promise<NoiseReducer | null> {
  try {
    binary ??= loadBinary();
    const [{ RnnoiseWorkletNode }, wasmBinary] = await Promise.all([import("@sapphi-red/web-noise-suppressor"), binary, context.audioWorklet.addModule(workletUrl)]);
    const node = new RnnoiseWorkletNode(context, { maxChannels: 1, wasmBinary });
    return { node, destroy: () => node.destroy() };
  } catch (error) {
    binary = null;
    console.warn("voz: a redução de ruído não carregou", error);
    return null;
  }
}
