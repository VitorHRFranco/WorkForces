import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import type { ShareButtonState } from "./share-button";

const TIP_MS = 3_000;

/** O terceiro da barrinha (#118): verde com a sua tela no ar, e o clique abre a janela para trocar ou parar. Cinza é `aria-disabled`, e não `disabled`: o motivo aparece com o mouse e com o teclado. */
export function ScreenButton({ state, onOpen }: { state: ShareButtonState; onOpen: () => void }) {
  const [tip, setTip] = useState(0);
  useEffect(() => {
    if (tip === 0) return;
    const timer = setTimeout(() => setTip(0), TIP_MS);
    return () => clearTimeout(timer);
  }, [tip]);
  useEffect(() => setTip(0), [state.kind]);
  const { kind } = state;
  const label = kind === "live" ? t("screen.manage") : kind === "barred" ? t("screen.onlyHere") : kind === "taken" ? t("screen.taken", { name: state.name }) : t("screen.share");
  const off = kind === "barred" || kind === "taken";
  return (
    <button
      type="button"
      class={["voice-button", "screen-button", kind === "live" ? "is-live" : "", off ? "is-grey" : "", tip > 0 ? "is-told" : ""].filter(Boolean).join(" ")}
      aria-label={label}
      aria-disabled={off}
      onClick={() => (off ? setTip(tip + 1) : onOpen())}
    >
      <Icon name={kind === "barred" ? "monitorBarrado" : "monitor"} size={24} />
      <span class="screen-tip" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}
