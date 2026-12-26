import { NEW_DESIGN, OFFICE_LOOKS, OFFICE_NAME_MAX, OFFICE_PLANS, PLAN_DESKS, suggestedAddress, type AppRoute, type HostAddressInfo, type HostSettingsInput, type HostStatus, type OfficeDesign, type OfficeFloor } from "@workforces/protocol";
import { useEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { setNextView } from "../flash";
import { localize, t } from "../i18n";
import { PostIt } from "../theme/postit";
import { ChoiceField, Choices } from "./launcher/choices";
import { fewerDesks, floorChoices, shownFloor } from "./launcher/design-options";
import { LauncherFrame } from "./launcher/frame";
import { PortBusy } from "./launcher/mine-view";
import { PlanPreview } from "./launcher/plan-preview";
import { navigate, routePath } from "../router";

/** Ouve o estado do escritório deste computador; o que chega pelo aviso vale mais que a primeira leitura. */
export function useHostStatus(onFirst: (status: HostStatus) => void, onError: () => void): [HostStatus | null, (status: HostStatus) => void] {
  const [status, setStatus] = useState<HostStatus | null>(null);
  useEffect(() => {
    let pushed = false;
    const off = bridge.host.onStatus((next) => {
      pushed = true;
      setStatus(next);
    });
    bridge.host.status().then((first) => {
      if (!pushed) setStatus(first);
      onFirst(first);
    }, onError);
    return off;
  }, []);
  return [status, setStatus];
}

const MODES = [
  { mode: "lan", title: "host.modeLan", line: "host.modeLanLine" },
  { mode: "wan", title: "host.modeWan", line: "host.modeWanLine" },
] as const;

/** A amostra de um piso; o de uma cor em cada sala mostra as cores dele. */
const floorSample = (floor: OfficeFloor | null) => (floor ? `url("/plans/floor-${floor}.png")` : ROOM_COLORS);
const ROOM_COLORS = "conic-gradient(#86ad78 25%, #645586 0 50%, #a6b0b4 0 75%, #588a9d 0)";

/**
 * Criar ou configurar o escritório deste computador (#40), na moldura da tela inicial. Esta tela só configura: o nome, a planta,
 * o visual e o piso (#126), com a prévia à esquerda, o modo e, na LAN, o endereço do convite. O estado, Entrar, Desligar e o que o roteador fez ficam em Meu escritório. Criar grava,
 * liga e entra; configurar grava e volta para Meu escritório.
 */
export function HostPage() {
  const [name, setName] = useState("");
  const [mode, setMode] = useState<HostSettingsInput["mode"]>("lan");
  const [address, setAddress] = useState("");
  const [design, setDesign] = useState<OfficeDesign>(NEW_DESIGN);
  /** O campo da senha do escritório: vazio ao editar mantém a atual (`officePassword: null`); "Tirar a senha" envia "". */
  const [officePassword, setOfficePassword] = useState("");
  const [removePassword, setRemovePassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Decidido na primeira leitura: quem chegou para criar continua criando, mesmo depois de a gravação criar o escritório. */
  const [creating, setCreating] = useState<boolean | null>(null);
  const [status, setStatus] = useHostStatus(
    (first) => {
      setCreating(!first.created);
      // O formulário começa com as escolhas salvas; o endereço salvo que sumiu dá lugar à sugestão.
      if (first.settings) {
        setName(first.settings.name ?? "");
        setMode(first.settings.mode);
        setDesign(first.settings.design);
      }
      const saved = first.addresses.find((info) => info.address === first.settings?.lanAddress);
      setAddress((saved ?? suggestedAddress(first.addresses))?.address ?? "");
    },
    () => setError(t("host.err.read")),
  );

  // A lista de redes mudou (um adaptador saiu): o endereço escolhido que sumiu dá lugar à sugestão, em vez de o select
  // mostrar uma opção e mandar outra (#17).
  const addresses = status?.addresses;
  useEffect(() => {
    if (!addresses || addresses.length === 0 || addresses.some((info) => info.address === address)) return;
    setAddress(suggestedAddress(addresses)?.address ?? "");
  }, [addresses, address]);

  const back = () => {
    if (creating === false) setNextView("meu");
    navigate("/");
  };

  const act = async (action: () => Promise<void>, failure: string) => {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  /** A rota da tela inicial traz o motivo da falha: ele aparece aqui mesmo. */
  const follow = (route: AppRoute) => {
    if (route.page === "launcher") setError(route.notice ?? null);
    else navigate(routePath(route));
  };

  const save = async (): Promise<boolean> => {
    // Na WAN o seletor de rede fica escondido: null deixa o app usar a sugestão do momento.
    const lan = mode === "wan" || address === "" ? null : address;
    // Vazio mantém a senha atual (ao criar, não há senha); "Tirar a senha" manda "" (#42).
    const password = removePassword ? "" : officePassword === "" ? null : officePassword;
    const result = await bridge.host.configure({ name, mode, lanAddress: lan, officePassword: password, design });
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setStatus(result.status);
    return true;
  };

  const submit = (event: Event) => {
    event.preventDefault();
    void act(
      async () => {
        if (!(await save())) return;
        if (creating) follow(await bridge.host.enter());
        else back();
      },
      creating ? t("host.err.create") : t("host.err.save"),
    );
  };

  const useAnotherPort = () => void act(async () => follow(await bridge.host.useAnotherPort()), t("host.err.start"));

  const passwordField = {
    value: officePassword,
    onInput: (e: { currentTarget: HTMLInputElement }) => {
      setOfficePassword(e.currentTarget.value);
      setRemovePassword(false);
    },
    maxLength: 200,
    autocomplete: "new-password",
  };

  // Escritório antigo, salvo sem nome: até a pessoa digitar um, o título é só "Configurar".
  const shownName = status?.settings?.name ?? (name.trim() || null);
  const title = creating === false ? (shownName ? t("host.editTitle", { name: shownName }) : t("launcher.configure")) : t("host.createTitle");
  // A porta ocupada tem o quadro dela; o texto do erro não aparece duas vezes.
  const portBusy = creating === true && status?.portBusy === true && status.settings !== null;
  const errors = [...new Set([error])].filter((text): text is string => text !== null && !(portBusy && text === status?.error));

  // O erro fica no alto, e o botão de salvar, no fim de uma coluna que rola: a tela sobe até ele.
  const column = useRef<HTMLElement>(null);
  useEffect(() => {
    if (error !== null) column.current?.scrollTo({ top: 0 });
  }, [error]);

  const fewer = creating === false ? fewerDesks(design, status?.settings?.design ?? null) : null;

  return (
    <LauncherFrame side={<PlanPreview design={design} />}>
      <section ref={column} class="launcher-vista host-vista" aria-label={title}>
        <header class="vista-head">
          <h2 class="wf-titulo">{title}</h2>
          <PostIt paper="escuro-2" size="pequeno" class="vista-voltar" label={t("common.back")} hint={null} onClick={back}>
            <span aria-hidden="true">{t("launcher.backVisible")}</span>
          </PostIt>
        </header>
        {errors.map((text) => (
          <p key={text} class="error" role="alert">
            {localize(text)}
          </p>
        ))}
        {portBusy && status?.settings && <PortBusy port={status.settings.port} busy={busy} onUseAnotherPort={useAnotherPort} />}
        {/* Sem a validação nativa: o nome vazio volta com a mensagem do app, no idioma dele (#17). */}
        {status && creating !== null && (
          <form class="host-form" onSubmit={submit} noValidate>
            <div class="host-card">
              <label>
                {t("host.officeName")}
                <input value={name} onInput={(e) => setName(e.currentTarget.value)} maxLength={OFFICE_NAME_MAX} />
              </label>
              <ChoiceField label={t("design.plan")}>
                <Choices
                  label={t("design.plan")}
                  value={design.plan}
                  options={OFFICE_PLANS.map((plan) => ({ value: plan, title: t(`design.plan.${plan}`), line: t("design.desks", { count: PLAN_DESKS[plan] }) }))}
                  onPick={(plan) => setDesign({ ...design, plan })}
                />
              </ChoiceField>
              {fewer && <p class="vista-nota" role="status">{t("design.fewerDesks", fewer)}</p>}
              <ChoiceField label={t("design.look")}>
                <Choices
                  label={t("design.look")}
                  value={design.look}
                  options={OFFICE_LOOKS.map((look) => ({ value: look, title: t(`design.look.${look}`), line: t(`design.lookLine.${look}`) }))}
                  onPick={(look) => setDesign({ ...design, look })}
                  class="host-tres"
                />
              </ChoiceField>
              {!creating && <p class="vista-nota">{t("design.decorNote")}</p>}
              <ChoiceField label={t("design.floor")}>
                <Choices
                  label={t("design.floor")}
                  value={shownFloor(design)}
                  options={floorChoices(design).map((floor) => ({ value: floor, title: floor ? t(`design.floor.${floor}`) : t("design.floor.colors"), sample: floorSample(floor) }))}
                  onPick={(floor) => setDesign({ ...design, floor })}
                  class="host-pisos"
                />
              </ChoiceField>
              <label>
                {t("host.officePassword")}
                <span class="senha-campo">
                  {showPassword ? <input type="text" {...passwordField} /> : <input type="password" {...passwordField} />}
                  <PostIt paper="escuro-2" size="pequeno" class="senha-mostrar" label={showPassword ? t("host.hidePassword") : t("host.showPassword")} hint={null} onClick={() => setShowPassword(!showPassword)}>
                    {showPassword ? t("host.hidePassword") : t("host.showPassword")}
                  </PostIt>
                </span>
              </label>
              <p class="vista-nota">
                {removePassword ? t("host.passwordRemoved") : status.settings?.hasOfficePassword ? t("host.officePasswordKeep") : t("host.officePasswordNote")}
              </p>
              {status.settings?.hasOfficePassword && !removePassword && (
                <PostIt paper="escuro-2" size="pequeno" class="senha-tirar" label={t("host.removePassword")} hint={null} onClick={() => {
                  setOfficePassword("");
                  setRemovePassword(true);
                }}>
                  {t("host.removePassword")}
                </PostIt>
              )}
              <Choices<HostSettingsInput["mode"]> label={t("host.mode")} value={mode} options={MODES.map((item) => ({ value: item.mode, title: t(item.title), line: t(item.line) }))} onPick={setMode} />
              {mode === "lan" && (
                <label>
                  {t("host.inviteAddress")}
                  <select value={address} onChange={(e) => setAddress(e.currentTarget.value)}>
                    {status.addresses.map((info) => (
                      <option key={info.address} value={info.address}>
                        {info.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {status.addresses.length === 0 && <p class="vista-nota">{t("host.noNetwork")}</p>}
            </div>
            {status.askingFirewall && <p class="vista-nota" role="status">{t("host.askingFirewall")}</p>}
            <div class="host-acoes">
              <button type="submit" class="wf-postit wf-grande wf-p-amarelo host-enviar" disabled={busy}>
                <span class="wf-postit-face">{creating ? t("host.createAndEnter") : t("common.save")}</span>
              </button>
            </div>
            {!creating && <p class="vista-nota">{t("host.restartNote")}</p>}
          </form>
        )}
      </section>
    </LauncherFrame>
  );
}
