import { useEffect, useRef, useState } from "preact/hooks";
import type { Music } from "../audio/music";
import { t } from "../i18n";

/** Configurações → Sons: a música do lounge (#125). O volume se ouve enquanto a pessoa arrasta, e é gravado ao soltar. */
export function MusicSettings({ music }: { music: Music }) {
  const [, setVersion] = useState(0);
  useEffect(() => music.subscribe(() => setVersion((version) => version + 1)), [music]);
  const slider = useRef<HTMLInputElement>(null);
  // O "change" nativo, de quando a pessoa solta: o preact/compat troca o onChange do input por onInput.
  useEffect(() => {
    const input = slider.current!;
    const onChange = () => music.save({ ...music.prefs, volume: Number(input.value) / 100 });
    input.addEventListener("change", onChange);
    return () => input.removeEventListener("change", onChange);
  }, [music]);

  const { prefs, loaded } = music;
  const volume = Math.round(prefs.volume * 100);
  return (
    <>
      <div class="pause-group">
        <label class="pause-row">
          <span>{t("prefs.musicOn")}</span>
          <input type="checkbox" class="wf-chave" checked={prefs.on} disabled={!loaded} aria-describedby="pause-music-hint" onChange={(event) => music.save({ ...prefs, on: event.currentTarget.checked })} />
        </label>
        <small id="pause-music-hint">{t("prefs.musicHint")}</small>
      </div>
      <label class={prefs.on ? "pause-row" : "pause-row is-mudo"}>
        <span>{t("prefs.musicVolume")}</span>
        <span class="pause-percent" aria-hidden="true">
          {volume}%
        </span>
        <input
          type="range"
          class="wf-volume"
          ref={slider}
          min={0}
          max={100}
          step={1}
          value={volume}
          style={{ "--nivel": `${volume}%` }}
          aria-label={t("prefs.musicVolume")}
          aria-valuetext={`${volume}%`}
          disabled={!loaded}
          onInput={(event) => music.preview({ ...prefs, volume: Number(event.currentTarget.value) / 100 })}
        />
      </label>
    </>
  );
}
