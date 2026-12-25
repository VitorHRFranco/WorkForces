import { useEffect, useRef, useState } from "preact/hooks";
import { lang, t } from "../i18n";
import { NORMAL_ZOOM, zoomText } from "./zoom";

const SHOWN_MS = 3_000;

/** A plaquinha do zoom (#138): aparece quando ele muda, e fica enquanto a câmera estiver longe do boneco. */
export function ZoomNote({ zoom, following, left, besideChat, onReset }: { zoom: number; following: boolean; left: number; besideChat: boolean; onReset: () => void }) {
  const [recent, setRecent] = useState(false);
  const last = useRef({ zoom, following });
  useEffect(() => {
    if (last.current.zoom === zoom && last.current.following === following) return;
    last.current = { zoom, following };
    setRecent(true);
    const timer = setTimeout(() => setRecent(false), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [zoom, following]);
  const normal = zoom === NORMAL_ZOOM && following;
  return (
    <div class={`zoom-note${recent || !following ? " is-shown" : ""}${besideChat ? "" : " is-above-chat"}`} style={{ "--zoom-left": `${left}px` }}>
      <span role="status">{zoomText(zoom, lang())}</span>
      {!normal && (
        <button type="button" class="zoom-reset" onClick={onReset}>
          {t("zoom.reset")}
        </button>
      )}
    </div>
  );
}
