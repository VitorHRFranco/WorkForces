import { Occupancy, OfficeName, type CurrentOffice } from "@workforces/protocol";
import { useEffect, useRef, useState } from "preact/hooks";
import { api, ApiError, errorText } from "../api";
import { bridge } from "../bridge";
import { navigate } from "../router";
import { localize, t } from "../i18n";
import { PostIt } from "../theme/postit";
import { LauncherFrame } from "./launcher/frame";
import { fullGate } from "./login-full";
import { occupancyLine } from "./launcher/launcher-menu";
import { loginName, loginNames } from "./login-name";

/** O nome que o escritório informou agora, se for um nome de verdade (uma linha, até 40 caracteres). */
const usableName = (name: unknown): string | null => {
  const parsed = OfficeName.safeParse(name);
  return parsed.success ? parsed.data : null;
};

/**
 * Entrar num escritório (#40, #42, #49), na moldura da tela inicial: "Entrar em <nome>" (ou o endereço, sem nome), a senha e,
 * se o escritório pedir, a senha do escritório. O nome é o do perfil (ou o da conta lembrada ali): nome que existe entra;
 * nome novo cria a conta. Trocar o nome é no Personalizar.
 */
export function LoginPage() {
  /** Com que nome entrar: o da conta lembrada neste escritório, ou o do perfil. */
  const [name, setName] = useState<string | null>(null);
  /** Os nomes a tentar: o mostrado e, se ele for recusado, o do perfil (`loginNames`). */
  const [names, setNames] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [office, setOffice] = useState<CurrentOffice | null>(null);
  const [officeName, setOfficeName] = useState<string | null>(null);
  const [officePassword, setOfficePassword] = useState("");
  /** O escritório pede a senha do escritório para criar conta (o `/api/health` diz). */
  const [passwordRequired, setPasswordRequired] = useState(false);
  /** A lotação que o `/api/health` informou (#70); null: escritório antigo ou resposta incoerente. */
  const [occupancy, setOccupancy] = useState<Occupancy | null>(null);
  /** Escritório cheio e sem conta lembrada (#70): o aviso no lugar do formulário, até "Já tenho mesa aqui". */
  const [full, setFull] = useState(false);
  /** O `/api/health` respondeu (ou falhou): até lá, nem o formulário nem o aviso, para o campo não sumir enquanto se digita. */
  const [healthRead, setHealthRead] = useState(false);
  const passwordField = useRef<HTMLInputElement>(null);
  /** Depois de "Já tenho mesa aqui", o foco vai para a senha (o botão focado sumiu). */
  const [focusPassword, setFocusPassword] = useState(false);
  useEffect(() => {
    if (focusPassword) passwordField.current?.focus();
  }, [focusPassword]);

  useEffect(() => {
    bridge.offices.current().then(
      (current) => {
        if (!current) {
          navigate("/", { replace: true });
          return;
        }
        setOffice(current);
        bridge.name.get().then(
          (profileName) => {
            const chosen = loginName(current, profileName);
            // Sem nome nenhum, a tela inicial manda ao Personalizar (a regra da primeira vez).
            if (chosen === null) navigate("/", { replace: true });
            else {
              setName(chosen);
              setNames(loginNames(current, profileName));
            }
          },
          () => {
            setName(current.userName);
            setNames(loginNames(current, null));
          },
        );
        // O nome (se ainda não está salvo) e se o escritório pede senha para criar conta; sem resposta, fica o endereço.
        api.health().then(
          (health) => {
            if (current.name === null) setOfficeName(usableName(health.name));
            setPasswordRequired(health.passwordRequired === true);
            const parsed = Occupancy.safeParse(health.occupancy);
            setOccupancy(parsed.success ? parsed.data : null);
            setFull(fullGate(current, health.occupancy) === "full");
            setHealthRead(true);
          },
          () => setHealthRead(true),
        );
      },
      () => navigate("/", { replace: true }),
    );
  }, []);

  const submit = async (event: Event) => {
    event.preventDefault();
    if (name === null) return;
    setBusy(true);
    setError(null);
    try {
      // No escritório deste computador o app manda a senha do escritório sozinho (#46). A senha não leva os espaços das pontas.
      const officeSecret = passwordRequired && !office?.hosted ? officePassword.trim() : undefined;
      const [first, ...others] = names;
      if (first === undefined) return;
      try {
        await api.join(first, password, officeSecret);
      } catch (failure) {
        // A conta lembrada recusou a senha: talvez tenha sido renomeada noutro computador. Tenta o nome do perfil só como
        // login (nunca cria conta: uma senha digitada errado não pode virar uma conta nova).
        if (!(failure instanceof ApiError && failure.status === 401) || others.length === 0) throw failure;
        await api.login(others[0]!, password).catch(() => {
          throw failure;
        });
      }
      navigate("/office", { replace: true });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const title = office ? t("login.title", { host: office.name ?? officeName ?? office.host }) : t("common.loading");

  return (
    <LauncherFrame>
      <section class="launcher-vista host-vista" aria-label={title}>
        <header class="vista-head">
          <h2 class="wf-titulo">{title}</h2>
          {occupancy && <p class="login-lotacao">{occupancyLine(occupancy)}</p>}
          <PostIt paper="escuro-2" size="pequeno" class="vista-voltar" label={t("common.backToOffices")} hint={null} onClick={() => navigate("/")}>
            <span aria-hidden="true">{t("launcher.backVisible")}</span>
          </PostIt>
        </header>
        {office && healthRead && (office.certificateChanged || office.sessionExpired) && (
          <div class="login-avisos">
            {office.certificateChanged && (
              <p class="aviso-laranja" role="alert">
                {t("login.certificateChanged")}
              </p>
            )}
            {office.sessionExpired && (
              <p class="aviso-azul" role="status">
                {t("login.expired")}
              </p>
            )}
          </div>
        )}
        {office && healthRead && full && occupancy && (
          <div class="host-form">
            <div class="host-card login-cheio" role="alert">
              <p>
                <strong>{t("login.full", { total: occupancy.desksTotal })}</strong>
              </p>
              <p class="vista-nota">{t("login.fullNote")}</p>
            </div>
            <div class="host-acoes">
              <button type="button" class="wf-postit wf-grande wf-p-amarelo host-enviar" onClick={() => navigate("/")}>
                <span class="wf-postit-face">{t("common.backToOffices")}</span>
              </button>
              <button
                type="button"
                class="login-tenho-mesa"
                onClick={() => {
                  setFull(false);
                  setFocusPassword(true);
                }}
              >
                {t("login.haveDesk")}
              </button>
            </div>
          </div>
        )}
        {office && healthRead && !full && (
          <form class="host-form" onSubmit={submit}>
            <div class="host-card">
              {name !== null && (
                <p class="login-como">
                  <strong>{t("login.as", { name })}</strong>
                  <small class="campo-regra">{t("login.changeName")}</small>
                </p>
              )}
              {/* O nome vai junto para o gerenciador de senhas do sistema saber de que conta é a senha. */}
              <input type="text" value={name ?? ""} autocomplete="username" hidden readOnly />
              <label>
                {t("common.password")}
                <input ref={passwordField} type="password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} autocomplete="current-password" />
              </label>
              {passwordRequired && !office?.hosted && (
                <label>
                  {t("join.officePassword")}
                  <input type="password" value={officePassword} onInput={(e) => setOfficePassword(e.currentTarget.value)} autocomplete="off" />
                </label>
              )}
              <p class="vista-nota">{t("join.newAccountNote")}</p>
              {error && (
                <p class="error" role="alert">
                  {localize(error)}
                </p>
              )}
            </div>
            <div class="host-acoes">
              <button type="submit" class="wf-postit wf-grande wf-p-amarelo host-enviar" disabled={busy || name === null}>
                <span class="wf-postit-face">{t("common.signIn")}</span>
              </button>
            </div>
          </form>
        )}
      </section>
    </LauncherFrame>
  );
}
