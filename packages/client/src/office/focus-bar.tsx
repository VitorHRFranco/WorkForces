import type { Focus } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n";
import { PostIt } from "../theme/postit";
import { focusLeft } from "./focus";

/** A barrinha de quem está em foco (#177), em cima da barra da voz: quanto falta, e o botão de encerrar antes. */
export function FocusBar({ focus, left, besideChat, onEnd }: { focus: Focus; left: number; besideChat: boolean; onEnd(): void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (focus.until === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [focus]);
  return (
    <div class={besideChat ? "focus-bar" : "focus-bar is-above-chat"} role="group" aria-label={t("status.focus")} style={{ "--focus-left": `${left}px` }}>
      <span class="wf-status-dot is-focus" aria-hidden="true" />
      <strong>{t("status.focus")}</strong>
      <span class="focus-left">{focusLeft(focus, now)}</span>
      <PostIt paper="amarelo" size="pequeno" class="wf-botao" label={t("focus.end")} hint={null} onClick={onEnd}>
        {t("focus.end")}
      </PostIt>
    </div>
  );
}
