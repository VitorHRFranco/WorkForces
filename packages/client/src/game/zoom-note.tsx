import { useEffect, useRef, useState } from "preact/hooks";
import { lang } from "../i18n";
import { zoomText } from "./zoom";

const SHOWN_MS = 3_000;

/** A plaquinha do zoom (#138): aparece quando ele muda, e some sozinha. */
export function ZoomNote({ zoom, left, besideChat }: { zoom: number; left: number; besideChat: boolean }) {
  const [recent, setRecent] = useState(false);
  const last = useRef(zoom);
  useEffect(() => {
    if (last.current === zoom) return;
    last.current = zoom;
    setRecent(true);
    const timer = setTimeout(() => setRecent(false), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [zoom]);
  return (
    <div role="status" class={`zoom-note${recent ? " is-shown" : ""}${besideChat ? "" : " is-above-chat"}`} style={{ "--zoom-left": `${left}px` }}>
      {zoomText(zoom, lang())}
    </div>
  );
}
