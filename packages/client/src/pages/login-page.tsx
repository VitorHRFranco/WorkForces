import { OfficeName, type CurrentOffice } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { api, errorText } from "../api";
import { bridge } from "../bridge";
import { navigate } from "../router";
import { t } from "../i18n";
import { PostIt } from "../theme/postit";
import { LauncherFrame } from "./launcher/frame";

/** O nome que o escritório informou agora, se for um nome de verdade (uma linha, até 40 caracteres). */
const usableName = (name: unknown): string | null => {
  const parsed = OfficeName.safeParse(name);
  return parsed.success ? parsed.data : null;
};

/** Entrar num escritório (#40), na moldura da tela inicial: "Entrar em <nome>" (ou o endereço, sem nome), nome e senha. */
export function LoginPage() {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [office, setOffice] = useState<CurrentOffice | null>(null);
  const [officeName, setOfficeName] = useState<string | null>(null);

  useEffect(() => {
    bridge.offices.current().then(
      (current) => {
        if (!current) {
          navigate("/", { replace: true });
          return;
        }
        setOffice(current);
        // Escritório ainda sem nome salvo (o "Já tenho conta" de agora): pergunta a ele; sem resposta, fica o endereço.
        if (current.name === null) api.health().then((health) => setOfficeName(usableName(health.name)), () => {});
      },
      () => navigate("/", { replace: true }),
    );
  }, []);

  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(name, password);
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
              {office.sessionExpired && (
                <p class="aviso-azul" role="status">
                  {t("login.expired")}
                </p>
              )}
              <label>
                {t("common.name")}
                <input value={name} onInput={(e) => setName(e.currentTarget.value)} autocomplete="username" autocapitalize="none" spellcheck={false} required />
              </label>
              <label>
                {t("common.password")}
                <input type="password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} autocomplete="current-password" required />
              </label>
              {error && (
                <p class="error" role="alert">
                  {error}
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
