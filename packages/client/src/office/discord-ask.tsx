import { useEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { t } from "../i18n";
import { PostIt } from "../theme/postit";

/** Quanto a pergunta fica na tela. Sem resposta, vale o não. */
const ASK_MS = 10_000;

/** A janela do app está minimizada ou na bandeja? */
function useWindowHidden(): boolean {
  const [hidden, setHidden] = useState(document.visibilityState === "hidden");
  useEffect(() => {
    const onVisibility = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    const off = bridge.windowState.onHidden(setHidden);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      off();
    };
  }, []);
  return hidden;
}

/**
 * "Mostrar atividade no Discord?" (#161): no canto, uma vez só, para quem entra num escritório com o Discord aberto e nunca
 * escolheu. `free`: nada cobre o escritório. Até lá ela espera, para o tempo não passar sem ninguém ver.
 */
export function DiscordAsk({ free, right, onFailed }: { free: boolean; right: number; onFailed(text: string): void }) {
  const [stage, setStage] = useState<"looking" | "waiting" | "open" | "done">("looking");
  const hidden = useWindowHidden();
  const mounted = useRef(true);

  useEffect(() => {
    void bridge.prefs.discord.ask().then(
      (ask) => mounted.current && setStage(ask ? "waiting" : "done"),
      () => {},
    );
    return () => void (mounted.current = false);
  }, []);

  const show = stage === "waiting" && free && !hidden;
  useEffect(() => {
    if (!show) return;
    setStage("open");
    // Mostrar já conta como "não": quem ignora, ou fecha o app no meio, não é perguntado de novo.
    void bridge.prefs.discord.set(false).catch(() => {});
  }, [show]);
  useEffect(() => {
    if (stage !== "open") return;
    const timer = setTimeout(() => setStage("done"), ASK_MS);
    return () => clearTimeout(timer);
  }, [stage]);

  if (stage !== "open") return null;
  const choose = (on: boolean) => {
    setStage("done");
    void bridge.prefs.discord.set(on).catch(() => on && mounted.current && onFailed(t("discord.saveFailed")));
  };
  return (
    <div class="discord-pergunta" role="status" style={{ right: `${right}px` }}>
      <b>{t("discord.ask")}</b>
      <small>{t("discord.askHint")}</small>
      <div class="discord-botoes">
        <PostIt paper="verde" size="pequeno" class="wf-botao" label={t("discord.yes")} hint={null} onClick={() => choose(true)}>
          {t("discord.yes")}
        </PostIt>
        <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("discord.no")} hint={null} onClick={() => choose(false)}>
          {t("discord.no")}
        </PostIt>
      </div>
      <span class="discord-tempo" aria-hidden="true" style={{ animationDuration: `${ASK_MS}ms` }} />
    </div>
  );
}
