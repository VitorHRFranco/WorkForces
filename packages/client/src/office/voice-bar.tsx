import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import type { MicError } from "../voice/capture";
import type { VoiceController } from "../voice/controller";
import { keyName, useVoiceVersion } from "../voice";

const ERROR_MS = 10_000;

export const pttKeyLabel = (code: string): string => keyName(code) ?? t(code === "ShiftRight" ? "voice.keyShift" : code === "ControlRight" ? "voice.keyCtrl" : "voice.keySpace");

export function micErrorText(error: MicError): string {
  return t(error === "none" ? "voice.errorNone" : error === "blocked" ? "voice.errorBlocked" : "voice.errorFailed");
}

/** A barrinha da voz (#89), embaixo no meio: o headset muta o que você ouve, e o microfone, a sua voz. `focusing`: em foco (#177), os dois ficam mudos até o fim. */
export function VoiceBar({ voice, left, focusing = false, onMicSettings, children }: { voice: VoiceController; left: number; focusing?: boolean; onMicSettings?: () => void; children?: ComponentChildren }) {
  useVoiceVersion(voice);
  const { error, prefs } = voice;
  const hearing = prefs.hearing && !focusing;
  const micOn = voice.micOn && !focusing;
  /** O aviso some sozinho; a mesma falha numa tentativa nova aparece de novo, porque tentar limpa o erro. */
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(error !== null);
    if (error === null) return;
    const timer = setTimeout(() => setShown(false), ERROR_MS);
    return () => clearTimeout(timer);
  }, [error]);
  const key = pttKeyLabel(prefs.pttKey);
  const ptt = prefs.mode === "ptt";
  const hearLabel = t(focusing ? "focus.hearing" : hearing ? "voice.mute" : "voice.unmute");
  const micLabel = t(focusing ? "focus.mic" : micOn ? "voice.micMute" : "voice.micUnmute");
  return (
    <div class="voice-bar" role="group" aria-label={t("voice.title")} style={{ left: `${left}px` }}>
      {shown && error !== null && (
        <div class="voice-error" role="alert">
          <span>{micErrorText(error)}</span>
          {error === "blocked" && onMicSettings && (
            <PostIt paper="amarelo" size="pequeno" class="wf-botao" label={t("voice.openSettings")} hint={null} onClick={onMicSettings}>
              {t("voice.openSettings")}
            </PostIt>
          )}
        </div>
      )}
      <button type="button" class={hearing ? "voice-button" : "voice-button is-off"} aria-label={hearLabel} title={hearLabel} disabled={focusing} onClick={() => voice.toggleHearing()}>
        <Icon name={hearing ? "headset" : "headsetMudo"} size={24} />
      </button>
      <button
        type="button"
        class={["voice-button", micOn ? "" : "is-off", voice.talking ? "is-talking" : ""].filter(Boolean).join(" ")}
        aria-label={micLabel}
        title={micOn && ptt ? t("voice.holdToTalk", { key }) : micLabel}
        disabled={focusing}
        onClick={() => voice.toggleMic()}
      >
        <Icon name={micOn ? "microfone" : "microfoneMudo"} size={24} />
        {micOn && ptt && (
          <span class="voice-key" aria-hidden="true">
            {key}
          </span>
        )}
      </button>
      {children}
    </div>
  );
}
