import type { HostStatus } from "@workforces/protocol";
import { Icon } from "../../theme/icon";
import { PostIt } from "../../theme/postit";
import { AddressChangedNotice, hostStateText } from "./host-text";
import { localize, t } from "../../i18n";
import { mineInfo } from "./launcher-menu";

/** A porta salva está ocupada (#40): o app não troca sozinho; "Usar outra porta" escolhe a seguinte livre, grava e liga. */
export function PortBusy({ port, busy, onUseAnotherPort }: { port: number; busy: boolean; onUseAnotherPort: () => void }) {
  return (
    <div class="port-busy" role="alert">
      <p>{t("host.portBusy", { port })}</p>
      <PostIt paper="escuro-2" size="pequeno" label={t("host.useAnotherPort")} hint={null} disabled={busy} onClick={onUseAnotherPort}>
        {t("host.useAnotherPort")}
      </PostIt>
      <p class="port-busy-note">{t("host.useAnotherPortNote")}</p>
    </div>
  );
}

/** A tela "Meu escritório" (spec 9): o escritório hospedado neste computador, com os mesmos comandos de antes. */
export function MineView(props: {
  host: HostStatus | null;
  busy: boolean;
  /** O aviso que a página mostra agora (para não repetir o erro do host logo abaixo dele). */
  flash: string | null;
  onBack: () => void;
  onEnter: () => void;
  onStop: () => void;
  onConfigure: () => void;
  onUseAnotherPort: () => void;
  onRemove: () => void;
}) {
  const { host } = props;
  const changing = host?.state === "starting" || host?.state === "stopping";
  return (
    <section class="launcher-vista" aria-label={t("launcher.mine")}>
      <header class="vista-head">
        <PostIt paper="escuro-2" size="pequeno" class="vista-voltar" label={t("common.back")} hint={null} onClick={props.onBack}>
          <span aria-hidden="true">{t("launcher.backVisible")}</span>
        </PostIt>
        <h2 class="wf-titulo">{t("launcher.mine")}</h2>
      </header>
      {host?.created && (
        <div class="mine-card">
          <div class="mine-top">
            <span class="mine-icon">
              <Icon name="computadores" size={26} />
            </span>
            <div class="office-info">
              <strong>{host.settings?.name ?? t("launcher.hosted")}</strong>
              <span>
                <span class={`office-reach ${host.state === "on" ? "up" : "checking"}`} aria-hidden="true" />
                {hostStateText(host)}
                {host.settings && ` · ${t(host.settings.mode === "lan" ? "launcher.mine.modeLan" : "launcher.mine.modeWan")}`}
              </span>
              {host.error && !host.portBusy && host.error !== props.flash && <span class="error">{localize(host.error)}</span>}
            </div>
          </div>
          {mineInfo(host).length > 0 && (
            <ul class="mine-info">
              {mineInfo(host).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {host.portBusy && host.settings && (
            <PortBusy port={host.settings.port} busy={props.busy} onUseAnotherPort={props.onUseAnotherPort} />
          )}
          {host.askingFirewall && <p class="vista-nota" role="status">{t("host.askingFirewall")}</p>}
          <div class="mine-acoes">
            <PostIt paper="amarelo" size="pequeno" class="vista-acao" label={host.state === "on" ? t("launcher.enter") : t("launcher.turnOnAndEnter")} hint={null} disabled={props.busy || changing} onClick={props.onEnter}>
              {host.state === "on" ? t("launcher.enter") : t("launcher.turnOnAndEnter")}
            </PostIt>
            {host.state === "on" && (
              <PostIt paper="escuro-2" size="pequeno" class="vista-acao" label={t("launcher.turnOff")} hint={null} onClick={props.onStop}>
                {t("launcher.turnOff")}
              </PostIt>
            )}
            <PostIt paper="escuro-2" size="pequeno" class="vista-acao" label={t("launcher.configure")} hint={null} onClick={props.onConfigure}>
              {t("launcher.configure")}
            </PostIt>
            <PostIt paper="escuro-2" size="pequeno" class="vista-acao" label={t("host.remove")} hint={null} disabled={props.busy || changing || host.askingFirewall} onClick={props.onRemove}>
              {t("host.remove")}
            </PostIt>
          </div>
        </div>
      )}
      {host && <AddressChangedNotice status={host} />}
      {/* Ligando ou desligando, nenhuma das duas frases vale ainda. */}
      {!changing && <p class="vista-nota">{host?.state === "on" ? t("launcher.noteOn") : t("launcher.noteOff")}</p>}
    </section>
  );
}
