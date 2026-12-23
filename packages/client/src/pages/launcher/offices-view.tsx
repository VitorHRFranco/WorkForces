import { officeFull, type Occupancy, type OfficeSummary } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../../theme/icon";
import { PostIt } from "../../theme/postit";
import { displayName } from "../../address";
import { occupancyLine, reachLine, type Reach } from "./launcher-menu";
import { t } from "../../i18n";

/** O "…" de um escritório: abre Trocar endereço (só com pino) e Esquecer; clique fora ou Esc fecha. */
function MoreMenu({ office, onForget, onStartChange }: { office: OfficeSummary; onForget: () => void; onStartChange: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div class="office-more" ref={root}>
      <PostIt paper="escuro-2" size="pequeno" label={t("launcher.more", { host: displayName(office) })} hint={null} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span class="office-more-dots" aria-hidden="true">
          •••
        </span>
      </PostIt>
      {open && (
        <div class="office-more-list">
          {/* Sem pino, nada prova que o endereço novo é o mesmo escritório: a sessão e o token iriam para qualquer um. */}
          {office.pinned && (
            <button
              type="button"
              class="office-more-item"
              aria-label={t("launcher.changeAddressOf", { host: displayName(office) })}
              onClick={() => {
                setOpen(false);
                onStartChange();
              }}
            >
              {t("launcher.changeAddress")}
            </button>
          )}
          <button
            type="button"
            class="office-more-item"
            aria-label={t("launcher.forgetOf", { host: displayName(office) })}
            onClick={() => {
              setOpen(false);
              onForget();
            }}
          >
            {t("launcher.forget")}
          </button>
        </div>
      )}
    </div>
  );
}

/** A tela "Escritórios" (spec 9): os escritórios de fora salvos, e os jeitos de entrar em outro. */
export function OfficesView(props: {
  offices: OfficeSummary[];
  reach: Record<string, Reach>;
  /** A lotação de cada escritório (#70). */
  occupancy: Record<string, Occupancy | null>;
  busy: boolean;
  changing: string | null;
  /** Os campos IP e Porta do "Trocar endereço" aberto. */
  changeFields: ComponentChildren;
  onBack: () => void;
  onEnter: (id: string) => void;
  onForget: (office: OfficeSummary) => void;
  onStartChange: (office: OfficeSummary) => void;
  onCancelChange: () => void;
  onSubmitChange: (event: Event, office: OfficeSummary) => void;
  addressForm: ComponentChildren;
}) {
  const [form, setForm] = useState(false);
  return (
    <section class="launcher-vista" aria-label={t("launcher.offices")}>
      <header class="vista-head">
        <PostIt paper="escuro-2" size="pequeno" class="vista-voltar" label={t("common.back")} hint={null} onClick={props.onBack}>
          <span aria-hidden="true">{t("launcher.backVisible")}</span>
        </PostIt>
        <h2 class="wf-titulo">{t("launcher.offices")}</h2>
      </header>
      {props.offices.length === 0 && <p class="vista-vazio">{t("launcher.noOffices")}</p>}
      <ul class="office-list">
        {props.offices.map((office) => {
          const reach = props.reach[office.id] ?? "checking";
          const occupancy = reach === "up" ? (props.occupancy[office.id] ?? null) : null;
          return (
            <li key={office.id} class="office-item">
              <div class="office-info">
                <strong title={displayName(office)}>{displayName(office)}</strong>
                {office.name !== null && <span class="office-host">{office.host}</span>}
                {office.pinHint && <span class="office-host">{t("launcher.certificate", { pin: office.pinHint })}</span>}
                <span>
                  {office.userName ? t("launcher.as", { user: office.userName }) : t("launcher.noAccount")} · <span class={`office-reach ${reach}`} aria-hidden="true" />
                  {reachLine(reach, office.pinned)}
                  {occupancy && ` · ${occupancyLine(occupancy)}`}
                  {occupancy && officeFull(occupancy) && <span class="office-cheio">{t("launcher.full")}</span>}
                </span>
              </div>
              <PostIt
                paper="amarelo"
                size="pequeno"
                class="office-enter"
                label={t("launcher.enterAt", { host: displayName(office) })}
                hint={null}
                disabled={props.busy}
                onClick={() => props.onEnter(office.id)}
              >
                {t("launcher.enter")}
              </PostIt>
              <MoreMenu office={office} onForget={() => props.onForget(office)} onStartChange={() => props.onStartChange(office)} />
              {office.pinned && props.changing === office.id && (
                <form class="office-change" onSubmit={(event) => props.onSubmitChange(event, office)}>
                  {props.changeFields}
                  <PostIt submit paper="amarelo" size="pequeno" class="wf-botao" label={t("common.save")} hint={null}>
                    {t("common.save")}
                  </PostIt>
                  <PostIt paper="escuro-2" size="pequeno" class="wf-botao" label={t("common.cancel")} hint={null} onClick={props.onCancelChange}>
                    {t("common.cancel")}
                  </PostIt>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <div class="vista-acoes">
        <PostIt paper="azul" size="pequeno" class="vista-acao" label={t("launcher.joinOffice")} hint={null} chosen={form} onClick={() => setForm(!form)}>
          <Icon name="conta" size={18} /> {t("launcher.joinOffice")}
        </PostIt>
      </div>
      {form && <div class="menu-form">{props.addressForm}</div>}
    </section>
  );
}
