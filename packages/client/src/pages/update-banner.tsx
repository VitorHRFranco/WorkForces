import type { UpdateStatus } from "@workforces/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import { updateView } from "./update-view";

/**
 * A faixa no topo do app, em qualquer tela, quando sai uma versão nova (#102, #167): primeiro com a linha do download, depois com o
 * "Atualizar", que instala e reabre. O processo principal manda o estado; aqui só se desenha. Fechada no X, só volta com
 * outra versão (ou na próxima abertura), e a atualização entra quando o app fechar.
 */
export function UpdateBanner() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  /** A versão que a pessoa fechou no X. */
  const [closed, setClosed] = useState<string | null>(null);
  const [hostOn, setHostOn] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    bridge.update.status().then(
      (first) => {
        // Um aviso que chegou antes desta resposta é mais novo do que ela.
        if (alive) setStatus((current) => current ?? first);
      },
      () => {},
    );
    bridge.host.status().then(
      (host) => {
        if (alive) setHostOn(host.state === "on");
      },
      () => {},
    );
    const offStatus = bridge.update.onStatus(setStatus);
    const offHost = bridge.host.onStatus((host) => setHostOn(host.state === "on"));
    return () => {
      alive = false;
      offStatus();
      offHost();
    };
  }, []);

  const shown = status !== null && status.version !== closed;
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

  const { text, alert, action, percent, closable } = updateView(status, hostOn);
  return (
    <div class="update-banner" ref={ref}>
      <p role={alert ? "alert" : "status"}>{text}</p>
      {action !== null && (
        <button type="button" class="update-banner-acao" onClick={() => void bridge.update.install()}>
          {action}
        </button>
      )}
      {closable && (
        <button type="button" class="update-banner-fechar" aria-label={t("common.close")} title={t("common.close")} onClick={() => setClosed(status.version)}>
          <Icon name="fechar" size={14} />
        </button>
      )}
      {percent !== null && (
        <span
          class="update-banner-progresso"
          role="progressbar"
          aria-label={text}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          style={{ transform: `scaleX(${percent / 100})` }}
        />
      )}
    </div>
  );
}
