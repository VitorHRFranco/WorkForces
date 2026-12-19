import { z } from "zod";

/** O servidor entende a conversa por voz (#89): `setVoice` e a conexão `/ws/voice`. */
export const FEATURE_VOICE = "voice";

/** O que a pessoa faz com a voz (#89): `hearing` = o headset não está mutado; `mic` = o microfone não está mutado. */
export const VoiceState = z.object({ hearing: z.boolean(), mic: z.boolean() });
export type VoiceState = z.infer<typeof VoiceState>;

/** A pessoa mutou ou desmutou o headset ou o microfone (#89). Só vai a um servidor que anunciou `FEATURE_VOICE`. */
export const SetVoice = z.object({ type: z.literal("setVoice"), state: VoiceState });

/** A voz de um jogador mudou (#89). Um cliente antigo ignora. */
export const PlayerVoice = z.object({ type: z.literal("playerVoice"), playerId: z.number().int().min(1), state: VoiceState });

export const VOICE = {
  sampleRate: 48_000,
  /** Um pacote Opus leva 20 ms de som. */
  frameMs: 20,
  /** Um pacote a 24 kbps tem uns 60 bytes; o maior medido, 119. */
  maxPacketBytes: 400,
  packetsPerSecond: 60,
  /** Até aqui (em pixels do mapa) a voz chega inteira; daí cai até sumir em `silentPx`. */
  fullPx: 96,
  /** As mesas vizinhas ficam a 120 px e as fileiras a 224 px: da sua mesa você ouve a do lado, e não a outra fileira. */
  silentPx: 224,
} as const;

const SEQ_BYTES = 2;
const PLAYER_BYTES = 4;

/** Página → servidor: u16 com o número do pacote (dá a volta) e o Opus. */
export function encodeVoiceUp(seq: number, opus: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(SEQ_BYTES + opus.length);
  new DataView(out.buffer).setUint16(0, seq & 0xffff);
  out.set(opus, SEQ_BYTES);
  return out;
}

/** Servidor → página: u32 com quem fala e o pacote como ele mandou. */
export function encodeVoiceDown(playerId: number, up: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(PLAYER_BYTES + up.length);
  new DataView(out.buffer).setUint32(0, playerId);
  out.set(up, PLAYER_BYTES);
  return out;
}

/** Null se o pacote está vazio ou passa do teto. */
export function parseVoiceUp(data: Uint8Array): { seq: number; opus: Uint8Array } | null {
  const size = data.length - SEQ_BYTES;
  if (size < 1 || size > VOICE.maxPacketBytes) return null;
  return { seq: new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(0), opus: data.subarray(SEQ_BYTES) };
}

export function parseVoiceDown(data: Uint8Array): { playerId: number; seq: number; opus: Uint8Array } | null {
  if (data.length < PLAYER_BYTES) return null;
  const up = parseVoiceUp(data.subarray(PLAYER_BYTES));
  const playerId = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0);
  return up && playerId > 0 ? { playerId, ...up } : null;
}

/** O volume da voz de quem está a esta distância: 1 até `fullPx`, caindo até 0 em `silentPx`. */
export function voiceGain(distance: number): number {
  return Math.min(1, Math.max(0, (VOICE.silentPx - distance) / (VOICE.silentPx - VOICE.fullPx)));
}

export type VoiceMode = "ptt" | "open";

/** As preferências de voz deste computador (#89). */
export interface VoicePrefs {
  /** Apertar para falar, ou microfone aberto. */
  mode: VoiceMode;
  /** O `KeyboardEvent.code` da tecla de falar: a posição no teclado, que não muda com o idioma dele. */
  pttKey: string;
  /** O `deviceId` do microfone e da saída de som; null = o padrão do sistema. */
  micId: string | null;
  outputId: string | null;
  /** O volume das vozes, de 0 a 1. */
  volume: number;
  /** O headset não está mutado. */
  hearing: boolean;
  /** Tira do microfone o barulho de fundo (RNNoise, neste computador). */
  noiseReduction: boolean;
}

export const DEFAULT_VOICE_PREFS: VoicePrefs = { mode: "ptt", pttKey: "KeyV", micId: null, outputId: null, volume: 1, hearing: true, noiseReduction: true };

/** As teclas que servem para falar: as outras já têm uso no app ou no sistema (o Caps Lock trocaria as maiúsculas a cada fala). */
const PTT_KEYS = /^(Key[A-Z]|Digit[06-9]|F([1-9]|1[0-9]|2[0-4])|Numpad[06-9]|Space|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash|IntlRo|ShiftRight|ControlRight|Insert|Home|End|PageUp|PageDown|Pause|ScrollLock)$/;
const WALK_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);

export function isPttKey(code: string): boolean {
  return PTT_KEYS.test(code) && !WALK_KEYS.has(code);
}

const deviceId = (value: unknown): string | null => (typeof value === "string" && value.length > 0 && value.length <= 256 ? value : null);

/** Lê as preferências campo a campo: o que falta ou não vale cai no padrão. */
export function parseVoicePrefs(value: unknown): VoicePrefs {
  const raw = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const volume = raw.volume;
  return {
    mode: raw.mode === "open" ? "open" : "ptt",
    pttKey: typeof raw.pttKey === "string" && isPttKey(raw.pttKey) ? raw.pttKey : DEFAULT_VOICE_PREFS.pttKey,
    micId: deviceId(raw.micId),
    outputId: deviceId(raw.outputId),
    volume: typeof volume === "number" && volume >= 0 && volume <= 1 ? volume : DEFAULT_VOICE_PREFS.volume,
    hearing: raw.hearing !== false,
    noiseReduction: raw.noiseReduction !== false,
  };
}
