import { isPttKey, type VoiceMode } from "@workforces/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { PostIt } from "../theme/postit";
import { useVoiceVersion, type Voice } from "../voice";
import { listen, micErrorOf, openMic, stopStream, type MicError } from "../voice/capture";
import { levelOf } from "../voice/timing";
import { micErrorText, pttKeyLabel } from "./voice-bar";

/** A fala normal fica perto de 0,1 de volume médio: a barra enche aí, e não só no grito. */
const FULL_LEVEL = 0.15;
/** A barra sobe na hora e cai aos poucos (a cada quadro de 20 ms), em vez de piscar entre as sílabas. */
const METER_FALL = 0.92;
const MODES: VoiceMode[] = ["ptt", "open"];

interface Device {
  id: string;
  label: string;
}

/** Os aparelhos ligados agora. "default" e "communications" são repetições dos outros: o padrão do sistema já é uma opção. */
async function devicesOf(kind: "audioinput" | "audiooutput"): Promise<Device[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((device) => device.kind === kind && !["", "default", "communications"].includes(device.deviceId))
    .map((device) => ({ id: device.deviceId, label: device.label }));
}

function DeviceSelect({ label, devices, chosen, onChoose }: { label: string; devices: Device[]; chosen: string | null; onChoose(id: string | null): void }) {
  const missing = chosen !== null && !devices.some((device) => device.id === chosen);
  return (
    <label class="voice-field">
      <span>{label}</span>
      <select value={chosen ?? ""} onChange={(event) => onChoose(event.currentTarget.value || null)}>
        <option value="">{t("voice.systemDefault")}</option>
        {missing && <option value={chosen}>{t("voice.unplugged")}</option>}
        {devices.map((device, index) => (
          <option key={device.id} value={device.id}>
            {device.label || `${label} ${index + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Configurações → Sons → Volumes: o volume das vozes (#89). */
export function VoiceVolume({ voice }: { voice: Voice }) {
  const { controller } = voice;
  useVoiceVersion(controller);
  const { prefs } = controller;
  const volume = Math.round(prefs.volume * 100);
  const saveVolume = (event: { currentTarget: HTMLInputElement }) => controller.setPrefs({ volume: Number(event.currentTarget.value) / 100 });
  return (
    <label class="pause-row">
      <span>{t("voice.volume")}</span>
      <span class="pause-percent" aria-hidden="true">
        {volume}%
      </span>
      <input type="range" class="wf-volume" min={0} max={100} step={1} value={volume} style={{ "--nivel": `${volume}%` }} aria-label={t("voice.volume")} aria-valuetext={`${volume}%`} onInput={saveVolume} />
    </label>
  );
}

/** Configurações → Sons → Comunicação (#89): o modo, a tecla, os aparelhos e os testes. Tudo vale na hora. */
export function VoiceSettings({ voice }: { voice: Voice }) {
  const { controller, playback } = voice;
  useVoiceVersion(controller);
  const { prefs } = controller;
  const [mics, setMics] = useState<Device[]>([]);
  const [outputs, setOutputs] = useState<Device[]>([]);
  /** Trocando a tecla: "wait" espera a próxima; "refused" também, depois de uma que o app já usa. */
  const [picking, setPicking] = useState<"wait" | "refused" | null>(null);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<MicError | null>(null);
  const loadDevices = useRef(() => {});
  const meter = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      void devicesOf("audioinput").then((list) => active && setMics(list), () => {});
      void devicesOf("audiooutput").then((list) => active && setOutputs(list), () => {});
    };
    loadDevices.current = load;
    load();
    navigator.mediaDevices.addEventListener("devicechange", load);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener("devicechange", load);
    };
  }, []);

  // Antes do desenho: quem aperta a tecla logo depois do clique não a perde.
  useLayoutEffect(() => {
    if (picking === null) return;
    // Na captura da janela: a tecla escolhida não anda, não abre o chat, e o Esc daqui não fecha as Configurações.
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.code === "Escape") return setPicking(null);
      if (!isPttKey(event.code)) return setPicking("refused");
      controller.setPrefs({ pttKey: event.code });
      setPicking(null);
    };
    const cancel = () => setPicking(null);
    addEventListener("keydown", onKey, true);
    addEventListener("blur", cancel);
    addEventListener("pointerdown", cancel, true);
    return () => {
      removeEventListener("keydown", onKey, true);
      removeEventListener("blur", cancel);
      removeEventListener("pointerdown", cancel, true);
    };
  }, [picking !== null]);

  // O teste abre o microfone só para a barra de nível: nada sai do computador.
  useEffect(() => {
    if (!testing) return;
    let active = true;
    controller.setTesting(true);
    let release = () => {};
    const run = async () => {
      const { stream } = await openMic(prefs.micId);
      if (!active) return stopStream(stream);
      release = () => stopStream(stream);
      loadDevices.current(); // com o microfone liberado, os aparelhos ganham nome
      let shown = 0;
      const stop = await listen(stream, prefs.noiseReduction, (samples) => {
        shown = Math.max(levelOf(samples), shown * METER_FALL);
        meter.current?.style.setProperty("--nivel", `${Math.min(100, Math.round((shown / FULL_LEVEL) * 100))}%`);
      });
      release = () => {
        stop();
        stopStream(stream);
      };
      if (!active) release();
    };
    run().catch((error: unknown) => {
      release();
      if (!active) return;
      setTestError(micErrorOf(error));
      setTesting(false);
    });
    return () => {
      active = false;
      release();
      controller.setTesting(false);
    };
  }, [testing, prefs.micId, prefs.noiseReduction]);

  return (
    <div class="voice-settings">
      <fieldset class="voice-modes">
        <legend>{t("voice.mode")}</legend>
        {MODES.map((mode) => (
          <label key={mode}>
            <input type="radio" name="voice-mode" checked={prefs.mode === mode} onChange={() => controller.setPrefs({ mode })} />
            <span>{t(mode === "ptt" ? "voice.modePtt" : "voice.modeOpen")}</span>
          </label>
        ))}
        <small>{t(prefs.mode === "ptt" ? "voice.modePttHint" : "voice.modeOpenHint")}</small>
      </fieldset>
      {prefs.mode === "ptt" && (
        <div class="pause-group">
          <div class="pause-row">
            <span>{t("voice.key")}</span>
            <span class="voice-key-row">
              <kbd class="voice-kbd">{picking === null ? pttKeyLabel(prefs.pttKey) : "…"}</kbd>
              <PostIt paper="azul" size="pequeno" class="pause-ver" label={t("voice.changeKey")} hint={null} onClick={() => setPicking("wait")}>
                {t("voice.change")}
              </PostIt>
            </span>
          </div>
          <small role="status">{picking === null ? "" : t(picking === "wait" ? "voice.pressKey" : "voice.keyTaken")}</small>
        </div>
      )}
      <DeviceSelect label={t("voice.mic")} devices={mics} chosen={prefs.micId} onChoose={(micId) => controller.setPrefs({ micId })} />
      <div class="pause-group">
        <label class="pause-row">
          <span>{t("voice.noise")}</span>
          <input
            type="checkbox"
            class="wf-chave"
            aria-describedby="voice-noise-hint"
            checked={prefs.noiseReduction}
            onChange={(event) => controller.setPrefs({ noiseReduction: event.currentTarget.checked })}
          />
        </label>
        <small id="voice-noise-hint">{t("voice.noiseHint")}</small>
      </div>
      <div class="voice-test">
        <PostIt
          paper={testing ? "amarelo" : "azul"}
          size="pequeno"
          class="pause-ver"
          label={t(testing ? "voice.stopTest" : "voice.testMic")}
          hint={null}
          onClick={() => {
            setTestError(null);
            setTesting(!testing);
          }}
        >
          {t(testing ? "voice.stopTest" : "voice.testMic")}
        </PostIt>
        <span class="voice-meter" ref={meter} aria-hidden="true" key={String(testing)} />
      </div>
      <small class="voice-test-note" role="status">
        {testError !== null ? micErrorText(testError) : testing ? t("voice.testing") : ""}
      </small>
      <DeviceSelect label={t("voice.output")} devices={outputs} chosen={prefs.outputId} onChoose={(outputId) => controller.setPrefs({ outputId })} />
      <div class="voice-test">
        <PostIt paper="azul" size="pequeno" class="pause-ver" label={t("voice.testOutput")} hint={null} onClick={() => void playback.test()}>
          {t("voice.testOutput")}
        </PostIt>
      </div>
    </div>
  );
}
