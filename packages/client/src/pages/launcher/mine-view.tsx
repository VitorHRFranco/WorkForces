import type { HostStatus } from "@workforces/protocol";
import { Icon } from "../../theme/icon";
import { PostIt } from "../../theme/postit";
import { AddressChangedNotice, hostStateText } from "../host-page";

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
}) {
  const { host } = props;
  const changing = host?.state === "starting" || host?.state === "stopping";
  return (
    <section class="launcher-vista" aria-label="Meu escritório">
      <header class="vista-head">
        <PostIt paper="escuro-2" size="pequeno" class="vista-voltar" label="Voltar" hint={null} onClick={props.onBack}>
          <span aria-hidden="true">‹ Voltar</span>
        </PostIt>
        <h2 class="wf-titulo">Meu escritório</h2>
      </header>
      {host?.created && (
        <div class="mine-card">
          <div class="mine-top">
            <span class="mine-icon">
              <Icon name="computadores" size={26} />
            </span>
            <div class="office-info">
              <strong>Hospedado neste computador</strong>
              <span>
                <span class={`office-reach ${host.state === "on" ? "up" : "checking"}`} aria-hidden="true" />
                {hostStateText(host)}
              </span>
              {host.error && host.error !== props.flash && <span class="error">{host.error}</span>}
            </div>
          </div>
          <div class="mine-acoes">
            <PostIt paper="amarelo" size="pequeno" class="vista-acao" label={host.state === "on" ? "Entrar" : "Ligar e entrar"} hint={null} disabled={props.busy || changing} onClick={props.onEnter}>
              {host.state === "on" ? "Entrar" : "Ligar e entrar"}
            </PostIt>
            {host.state === "on" && (
              <PostIt paper="escuro-2" size="pequeno" class="vista-acao" label="Desligar" hint={null} onClick={props.onStop}>
                Desligar
              </PostIt>
            )}
            <PostIt paper="escuro-2" size="pequeno" class="vista-acao" label="Configurar" hint={null} onClick={props.onConfigure}>
              Configurar
            </PostIt>
          </div>
        </div>
      )}
      {host && <AddressChangedNotice status={host} />}
      <p class="vista-nota">
        {host?.state === "on"
          ? 'Quem tiver o convite entra pelo endereço acima. Para chamar mais gente, use "Gerar convite" no menu Escritório.'
          : "Ligue o escritório para ver o endereço dos convites."}
      </p>
    </section>
  );
}
