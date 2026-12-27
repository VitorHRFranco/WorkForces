import { useEffect, useRef, useState } from "preact/hooks";
import { MUSIC_GAP_MS } from "@workforces/protocol";
import type { Music } from "../audio/music";
import type { OfficeScene } from "../game/office-scene";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { useVoiceVersion } from "../voice";
import type { VoiceController } from "../voice/controller";
import { MapCard } from "./map-card";
import "./music-card.css";

/** De quanto em quanto a barra do tempo anda. */
const TICK_MS = 250;

/** Por que a pessoa não ouve a música, com o cartão aberto: ela a desligou, ou mutou todos. */
export function cardNote({ on, hearing }: { on: boolean; hearing: boolean }): "off" | "deaf" | null {
  if (!on) return "off";
  return hearing ? null : "deaf";
}

/** A música de agora em cima do aparelho de som (#125), com os botões que passam a faixa para todos. */
export function MusicCard({ music, voice, scene, onSkip, onClose }: { music: Music; voice: VoiceController; scene: () => OfficeScene | null; onSkip(to: "next" | "previous", from: string): void; onClose(): void }) {
  const [, setTick] = useState(0);
  const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(waiting.current), []);
  useVoiceVersion(voice);
  useEffect(() => {
    const redraw = () => setTick((tick) => tick + 1);
    const ticker = setInterval(redraw, TICK_MS);
    const off = music.subscribe(redraw);
    return () => {
      clearInterval(ticker);
      off();
    };
  }, [music]);

  const now = music.now();
  if (!now) return null;
  const { track, at } = now;
  /** O clique logo depois de uma troca espera o segundo que o servidor pede entre duas, em vez de se perder. */
  const skip = (to: "next" | "previous") => {
    clearTimeout(waiting.current);
    const send = () => {
      const current = music.now();
      if (current) onSkip(to, current.track.id);
    };
    const wait = MUSIC_GAP_MS - (music.now()?.at ?? 0) * 1000;
    if (wait > 0) waiting.current = setTimeout(send, wait);
    else send();
  };
  const note = music.loaded ? cardNote({ on: music.prefs.on, hearing: voice.prefs.hearing }) : null;
  return (
    <MapCard class="musica-cartao" label={t("music.card")} rect={() => scene()?.musicRect() ?? null} onClose={onClose}>
      <div class="musica-faixa" role="status">
        <b title={track.title}>{track.title}</b>
        <small>{track.artist}</small>
      </div>
      <PostIt paper="neutro" size="pequeno" label={t("music.previous")} onClick={() => skip("previous")}>
        <Icon name="anterior" size={22} />
      </PostIt>
      <PostIt paper="amarelo" size="pequeno" label={t("music.next")} onClick={() => skip("next")}>
        <Icon name="proxima" size={22} />
      </PostIt>
      <i class="musica-tempo" style={{ "--tocado": `${(at / track.seconds) * 100}%` }} />
      {note && (
        <div class="musica-aviso">
          <p>{t(`music.${note}`)}</p>
          {note === "off" ? (
            <PostIt paper="verde" size="pequeno" label={t("music.turnOn")} hint={null} onClick={() => music.save({ ...music.prefs, on: true })}>
              {t("music.turnOn")}
            </PostIt>
          ) : (
            <PostIt paper="verde" size="pequeno" label={t("voice.unmute")} hint={null} onClick={() => voice.toggleHearing()}>
              {t("voice.unmute")}
            </PostIt>
          )}
        </div>
      )}
    </MapCard>
  );
}
