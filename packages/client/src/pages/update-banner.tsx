import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { t } from "../i18n";
import { Icon } from "../theme/icon";

/**
 * A faixa no topo do app, em qualquer tela, quando há versão nova baixada (#102). Com o escritório deste computador ligado,
 * diz que ele desliga e volta sozinho; se o reinício não sai, diz o que fazer. Fechada no X, só volta com outra versão (ou na
 * próxima abertura), e a atualização entra quando o app fechar.
 */
export function UpdateBanner() {
  const [version, setVersion] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [hostOn, setHostOn] = useState(false);
  const [state, setState] = useState<"ready" | "updating" | "failed">("ready");
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    bridge.update.current().then(
      (current) => {
        if (alive && current !== null) setVersion(current);
      },
      () => {},
    );
    bridge.host.status().then(
      (status) => {
        if (alive) setHostOn(status.state === "on");
      },
      () => {},
    );
    const offReady = bridge.update.onReady((ready) => {
      setVersion(ready);
      setClosed(false);
      setState("ready");
    });
    const offFailed = bridge.update.onFailed(() => {
      setClosed(false);
      setState("failed");
    });
    const offHost = bridge.host.onStatus((status) => setHostOn(status.state === "on"));
    return () => {
      alive = false;
      offReady();
      offFailed();
      offHost();
    };
  }, []);

  const shown = version !== null && !closed;
  // A altura vai para o CSS: o escritório, os avisos e as janelas começam embaixo da faixa, que pode ter mais de uma linha.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!shown || !element) return;
    const root = document.documentElement.style;
    const measure = () => root.setProperty("--wf-faixa", `${element.getBoundingClientRect().height}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.removeProperty("--wf-faixa");
    };
  }, [shown]);

  if (!shown) return null;

  const update = () => {
    setState("updating");
    bridge.update.restart().catch(() => setState("failed"));
  };
  return (
    <div class="update-banner" ref={ref}>
      <p role={state === "failed" ? "alert" : "status"}>
        {state === "failed" ? t("update.failed") : `${t("update.ready", { version })}${hostOn ? ` ${t("update.hostOn")}` : ""}`}
      </p>
      {state !== "failed" && (
        <button type="button" class="update-banner-acao" disabled={state === "updating"} onClick={update}>
          {t(state === "updating" ? "update.updating" : "update.restart")}
        </button>
      )}
      <button type="button" class="update-banner-fechar" aria-label={t("common.close")} title={t("common.close")} onClick={() => setClosed(true)}>
        <Icon name="fechar" size={14} />
      </button>
    </div>
  );
}
