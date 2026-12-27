import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { MUSIC_GAP_MS } from "@workforces/protocol";
import type { Music } from "../audio/music";
import type { OfficeScene } from "../game/office-scene";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { useVoiceVersion } from "../voice";
import type { VoiceController } from "../voice/controller";
import "./music-card.css";

/** De quanto em quanto a barra do tempo anda. */
const TICK_MS = 250;
/** A distância até o aparelho, onde cabe a ponta, e a folga até as bordas do palco. */
const GAP = 12;
const MARGIN = 8;
/** A ponta não entra no canto arredondado. */
const TIP_INSET = 20;

/** Por que a pessoa não ouve a música, com o cartão aberto: ela a desligou, ou mutou todos. */
export function cardNote({ on, hearing }: { on: boolean; hearing: boolean }): "off" | "deaf" | null {
  if (!on) return "off";
  return hearing ? null : "deaf";
}

/** Onde o cartão fica no palco: em cima do aparelho ou, sem espaço, embaixo. `tip`: onde a ponta aponta para ele, a partir da esquerda. */
export function cardSpot(device: { x0: number; y0: number; x1: number; y1: number }, card: { width: number; height: number }, stage: { width: number; height: number }): { left: number; top: number; tip: number; below: boolean } {
  const middle = (device.x0 + device.x1) / 2;
  const left = Math.max(MARGIN, Math.min(middle - card.width / 2, stage.width - MARGIN - card.width));
  const above = device.y0 - GAP - card.height;
  const below = above < MARGIN;
  return { left, top: below ? device.y1 + GAP : above, tip: Math.max(TIP_INSET, Math.min(middle - left, card.width - TIP_INSET)), below };
}

/** A música de agora em cima do aparelho de som (#125), com os botões que passam a faixa para todos. */
export function MusicCard({ music, voice, scene, onSkip, onClose }: { music: Music; voice: VoiceController; scene: () => OfficeScene | null; onSkip(to: "next" | "previous", from: string): void; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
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

  // O aparelho anda na tela com a câmera e o zoom: o cartão o segue quadro a quadro.
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const card = box.current;
      const stage = card?.offsetParent?.getBoundingClientRect();
      const device = scene()?.musicRect();
      if (!card || !stage || !device) return;
      const at = cardSpot({ x0: device.x0 - stage.left, y0: device.y0 - stage.top, x1: device.x1 - stage.left, y1: device.y1 - stage.top }, { width: card.offsetWidth, height: card.offsetHeight }, stage);
      card.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`;
      card.style.setProperty("--ponta", `${Math.round(at.tip)}px`);
      card.classList.toggle("is-embaixo", at.below);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [scene]);

  useLayoutEffect(() => {
    // Antes de todos: o Esc fecha só o cartão, e não abre a pausa.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector(".modal")) return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    // O clique no próprio aparelho é da cena: ele fecha o que abriu.
    const onDown = (event: PointerEvent) => {
      if (box.current?.contains(event.target as Node) || (event.target instanceof HTMLCanvasElement && scene()?.onMusicDevice({ x: event.clientX, y: event.clientY }))) return;
      closeRef.current();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [scene]);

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
    <div class="musica-cartao" ref={box} role="group" aria-label={t("music.card")}>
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
    </div>
  );
}
