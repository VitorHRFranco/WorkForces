import { DEFAULT_VOICE_PREFS, hearingGain, roomAt, voiceGain, type AppBridge, type DeskStates, type OfficeMap, type Point, type VoicePrefs, type VoiceState } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { MicCapture } from "./capture";
import { VoiceController } from "./controller";
import { VoiceLink } from "./link";
import { VoicePlayback } from "./playback";

const TICK_MS = 100;
/** Arrastando o volume, grava só quando a pessoa para. */
const SAVE_MS = 300;

/**
 * O volume entre duas pessoas (#89), com a mesma regra do servidor: a sala isola, e a mesa com dono contém a voz (#109).
 * `desks` null: um servidor antigo, sem a bolha da mesa.
 */
export function gainBetween(map: Pick<OfficeMap, "rooms" | "desks">, desks: DeskStates | null, speaker: Point, listener: Point): number {
  if (desks) return hearingGain(map, desks, speaker, listener);
  const room = roomAt(map, speaker);
  if (room !== roomAt(map, listener)) return 0;
  return room !== null ? 1 : voiceGain(Math.hypot(speaker.x - listener.x, speaker.y - listener.y));
}

/** O que o mapa e a lista mostram ao lado do nome. */
export type VoiceMark = "speaking" | "muted" | "deaf";

export function voiceMark(state: VoiceState | undefined, speaking: boolean): VoiceMark | null {
  if (!state) return null;
  if (!state.hearing) return "deaf";
  if (!state.mic) return "muted";
  return speaking ? "speaking" : null;
}

export interface Voice {
  controller: VoiceController;
  playback: VoicePlayback;
  /** Entrou ou voltou ao escritório; espera as preferências, para quem deixou o headset mutado não ouvir nada antes delas. */
  enter(): void;
  leave(): void;
  dispose(): void;
}

/** Leituras para os testes E2E: o que saiu do microfone, o que chegou e o que tocou de fato. */
export interface VoiceHook {
  sent(): number;
  received(): number;
  peak(): number;
  micOpen(): boolean;
  clear(): void;
}

export function createVoice(
  bridge: AppBridge,
  deps: { sendState(state: VoiceState): boolean; gainOf(playerId: number): number; onFellBack(): void },
): Voice {
  let sent = 0;
  let received = 0;
  const playback = new VoicePlayback();
  const mic: MicCapture = new MicCapture({
    onPacket: (opus) => controller.packet(opus),
    onLost: () => controller.micLost(),
    onFellBack: deps.onFellBack,
  });
  const link = new VoiceLink(bridge.voice, (playerId, seq, opus) => {
    received++;
    controller.heard(playerId, seq, opus);
  });
  let unsaved: VoicePrefs | null = null;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(saveTimer);
    if (unsaved) void bridge.prefs.voice.set(unsaved).catch(() => {});
    unsaved = null;
  };
  const controller: VoiceController = new VoiceController({
    mic,
    playback,
    link: {
      start: () => link.start(),
      stop: () => link.stop(),
      send: (opus) => {
        const ok = link.send(opus);
        if (ok) sent++;
        return ok;
      },
    },
    sendState: deps.sendState,
    gainOf: deps.gainOf,
    savePrefs: (prefs) => {
      unsaved = prefs;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, SAVE_MS);
    },
    now: () => performance.now(),
  });
  let loaded = false;
  let inside = false;
  let disposed = false;
  void bridge.prefs.voice
    .get()
    .catch(() => DEFAULT_VOICE_PREFS)
    .then((prefs) => {
      if (disposed) return;
      loaded = true;
      controller.load(prefs);
      if (inside) controller.enter();
    });
  const ticker = setInterval(() => controller.tick(), TICK_MS);
  const onDevices = () => playback.devicesChanged();
  navigator.mediaDevices?.addEventListener("devicechange", onDevices);
  const hook: VoiceHook = {
    sent: () => sent,
    received: () => received,
    peak: () => playback.peak(),
    micOpen: () => mic.isOpen,
    clear: () => {
      sent = received = 0;
      playback.clearPeak();
    },
  };
  (window as Window & { __wfVoice?: VoiceHook }).__wfVoice = hook;
  return {
    controller,
    playback,
    enter: () => {
      inside = true;
      if (loaded) controller.enter();
    },
    leave: () => {
      inside = false;
      controller.leave();
    },
    dispose: () => {
      disposed = true;
      save();
      clearInterval(ticker);
      navigator.mediaDevices?.removeEventListener("devicechange", onDevices);
      controller.dispose();
      link.dispose();
      playback.close();
    },
  };
}

/** Redesenha o componente quando algo da voz muda (um botão, quem está falando, um erro). */
export function useVoiceVersion(controller: VoiceController | null): void {
  const [, setVersion] = useState(0);
  useEffect(() => controller?.subscribe(() => setVersion((version) => version + 1)), [controller]);
}

let layout: ReadonlyMap<string, string> | null = null;
/** O que está escrito na tecla muda com o teclado (KeyQ é "A" num francês): o navegador diz. */
void (navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<ReadonlyMap<string, string>> } }).keyboard
  ?.getLayoutMap()
  .then((map) => (layout = map))
  .catch(() => {});

/** O nome da tecla de falar; null para as que têm nome em cada idioma. */
export function keyName(code: string): string | null {
  if (code === "Space" || code === "ShiftRight" || code === "ControlRight") return null;
  return layout?.get(code)?.toUpperCase() ?? code.replace(/^(Key|Digit)/, "").replace(/([a-z])([A-Z0-9])/g, "$1 $2");
}
