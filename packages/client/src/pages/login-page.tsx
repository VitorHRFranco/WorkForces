import { OfficeName, type CurrentOffice } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { api, errorText } from "../api";
import { bridge } from "../bridge";
import { navigate } from "../router";
import { localize, t } from "../i18n";
import { PostIt } from "../theme/postit";
import { LauncherFrame } from "./launcher/frame";

/** O nome que o escritório informou agora, se for um nome de verdade (uma linha, até 40 caracteres). */
const usableName = (name: unknown): string | null => {
  const parsed = OfficeName.safeParse(name);
  return parsed.success ? parsed.data : null;
};

/**
 * Entrar num escritório (#40, #42), na moldura da tela inicial: "Entrar em <nome>" (ou o endereço, sem nome), nome, senha e,
 * se o escritório pedir, a senha do escritório. Nome que existe entra; nome novo cria a conta.
 */
export function LoginPage() {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [office, setOffice] = useState<CurrentOffice | null>(null);
  const [officeName, setOfficeName] = useState<string | null>(null);
  const [officePassword, setOfficePassword] = useState("");
  /** O escritório pede a senha do escritório para criar conta (o `/api/health` diz). */
  const [passwordRequired, setPasswordRequired] = useState(false);

  useEffect(() => {
    bridge.offices.current().then(
      (current) => {
        if (!current) {
          navigate("/", { replace: true });
          return;
        }
        setOffice(current);
        // O nome (se ainda não está salvo) e se o escritório pede senha para criar conta; sem resposta, fica o endereço.
        api.health().then(
          (health) => {
            if (current.name === null) setOfficeName(usableName(health.name));
            setPasswordRequired(health.passwordRequired === true);
          },
          () => {},
        );
      },
      () => navigate("/", { replace: true }),
    );
  }, []);

  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // No escritório deste computador o app manda a senha do escritório sozinho (#46). A senha não leva os espaços das pontas.
      await api.join(name, password, passwordRequired && !office?.hosted ? officePassword.trim() : undefined);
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
          <PostIt paper="escuro-2" size="pequeno" class="vista-voltar" label={t("common.backToOffices")} hint={null} onClick={() => navigate("/")}>
            <span aria-hidden="true">{t("launcher.backVisible")}</span>
          </PostIt>
        </header>
        {office && (
          <form class="host-form" onSubmit={submit}>
            <div class="host-card">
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
              <label>
                {t("common.name")}
                <small class="campo-regra">{t("join.nameRule")}</small>
                <input value={name} onInput={(e) => setName(e.currentTarget.value)} autocomplete="username" autocapitalize="none" spellcheck={false} required />
              </label>
              <label>
                {t("common.password")}
                <input type="password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} autocomplete="current-password" required />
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
              <button type="submit" class="wf-postit wf-grande wf-p-amarelo host-enviar" disabled={busy}>
                <span class="wf-postit-face">{t("common.signIn")}</span>
              </button>
            </div>
          </form>
        )}
      </section>
    </LauncherFrame>
  );
}
