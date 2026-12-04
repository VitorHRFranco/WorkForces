import type { OfficeSummary } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../../theme/icon";
import { PostIt } from "../../theme/postit";
import { reachLine, type Reach } from "./launcher-menu";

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
      <PostIt paper="escuro-2" size="pequeno" label={`Mais opções de ${office.host}`} hint={null} aria-expanded={open} onClick={() => setOpen(!open)}>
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
              aria-label={`Trocar o endereço de ${office.host}`}
              onClick={() => {
                setOpen(false);
                onStartChange();
              }}
            >
              Trocar endereço
            </button>
          )}
          <button
            type="button"
            aria-label={`Esquecer ${office.host}`}
            onClick={() => {
              setOpen(false);
              onForget();
            }}
          >
            Esquecer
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
  busy: boolean;
  changing: string | null;
  newAddress: string;
  onBack: () => void;
  onEnter: (id: string) => void;
  onForget: (office: OfficeSummary) => void;
  onStartChange: (office: OfficeSummary) => void;
  onCancelChange: () => void;
  onNewAddress: (value: string) => void;
  onSubmitChange: (event: Event, office: OfficeSummary) => void;
  inviteForm: ComponentChildren;
  addressForm: ComponentChildren;
}) {
  const [form, setForm] = useState<"convite" | "conta" | null>(null);
  return (
    <section class="launcher-vista" aria-label="Escritórios">
      <header class="vista-head">
        <PostIt paper="escuro-2" size="pequeno" class="vista-voltar" label="Voltar" hint={null} onClick={props.onBack}>
          <span aria-hidden="true">‹ Voltar</span>
        </PostIt>
        <h2 class="wf-titulo">Escritórios</h2>
      </header>
      {props.offices.length === 0 && <p class="vista-vazio">Nenhum escritório ainda. Entre com o convite que você recebeu.</p>}
      <ul class="office-list">
        {props.offices.map((office) => {
          const reach = props.reach[office.id] ?? "checking";
          return (
            <li key={office.id} class="office-item">
              <div class="office-info">
                <strong title={office.host}>{office.host}</strong>
                <span>
                  {office.userName ? `como ${office.userName}` : "sem conta salva"} · <span class={`office-reach ${reach}`} aria-hidden="true" />
                  {reachLine(reach, office.pinned)}
                </span>
              </div>
              <PostIt
                paper="amarelo"
                size="pequeno"
                class="office-enter"
                label={`Entrar em ${office.host}`}
                hint={null}
                disabled={props.busy}
                onClick={() => props.onEnter(office.id)}
              >
                Entrar
              </PostIt>
              <MoreMenu office={office} onForget={() => props.onForget(office)} onStartChange={() => props.onStartChange(office)} />
              {office.pinned && props.changing === office.id && (
                <form class="office-change" onSubmit={(event) => props.onSubmitChange(event, office)}>
                  <label>
                    Novo endereço
                    <input value={props.newAddress} onInput={(e) => props.onNewAddress(e.currentTarget.value)} autocapitalize="none" spellcheck={false} required />
                  </label>
                  <button type="submit" class="wf-primary">
                    Salvar
                  </button>
                  <button type="button" onClick={props.onCancelChange}>
                    Cancelar
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <div class="vista-acoes">
        <PostIt paper="azul" size="pequeno" class="vista-acao" label="Entrar com convite" hint={null} chosen={form === "convite"} onClick={() => setForm(form === "convite" ? null : "convite")}>
          <Icon name="convite" size={18} /> Entrar com convite
        </PostIt>
        <PostIt paper="escuro-2" size="pequeno" class="vista-acao" label="Já tenho conta" hint={null} chosen={form === "conta"} onClick={() => setForm(form === "conta" ? null : "conta")}>
          <Icon name="conta" size={18} /> Já tenho conta
        </PostIt>
      </div>
      {form === "convite" && <div class="menu-form">{props.inviteForm}</div>}
      {form === "conta" && <div class="menu-form">{props.addressForm}</div>}
    </section>
  );
}
