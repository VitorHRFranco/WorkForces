import type { Appearance, AppRoute, OfficeSummary } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { CustomizeModal } from "../customize/customize-modal";
import { takeFlash } from "../flash";
import { navigate, routePath } from "../router";
import { CreditsModal } from "../credits/credits-modal";
import { chooseLanguage, lang, t } from "../i18n";
import { Logo } from "../theme/logo";
import { useHostStatus } from "./host-page";
import { HomeMenu } from "./launcher/home-menu";
import { launcherMenu, mineNote, stageName, type Reach } from "./launcher/launcher-menu";
import { randomAppearance } from "../customize/options";
import { MineView } from "./launcher/mine-view";
import { OfficesView } from "./launcher/offices-view";
import { Stage } from "./launcher/stage";
import { UpdateNotice } from "./update-notice";

type View = "inicio" | "escritorios" | "meu";

/**
 * A tela inicial (spec 9): o logo, o palco com a personagem e, à direita, o menu de post-its ou uma das telas internas
 * (Escritórios, Meu escritório). O que acontece por trás (convite, host, diagnóstico) é o de sempre.
 */
export function LauncherPage() {
  const [offices, setOffices] = useState<OfficeSummary[] | null>(null);
  const [reach, setReach] = useState<Record<string, Reach>>({});
  const [flash, setFlashText] = useState<string | null>(() => takeFlash());
  const [customizing, setCustomizing] = useState(false);
  const [credits, setCredits] = useState(false);
  const [invite, setInvite] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState<string | null>(null);
  const [newAddress, setNewAddress] = useState("");
  const [view, setView] = useState<View>("inicio");
  const [appearance, setAppearance] = useState<Appearance | null>(null);
  // Sem aparência salva, uma aleatória só, a mesma no palco e no Personalizar (antes cada um sorteava a sua).
  const [fallback] = useState(() => randomAppearance());
  /** A leitura do status do host falhou (o menu não oferece "Criar escritório" por engano). */
  const [hostFailed, setHostFailed] = useState(false);
  const [host, setHost] = useHostStatus(
    () => {},
    () => {
      setHostFailed(true);
      setFlashText(t("launcher.err.host"));
    },
  );

  const load = () =>
    bridge.offices.list().then(
      (list) => {
        setOffices(list);
        // O escritório deste computador fica em "Meu escritório", e não na lista comum.
        for (const office of list.filter((entry) => !entry.hosted)) {
          setReach((current) => ({ ...current, [office.id]: "checking" }));
          bridge.offices.reachable(office.id).then(
            (up) => setReach((current) => ({ ...current, [office.id]: up ? "up" : "down" })),
            () => setReach((current) => ({ ...current, [office.id]: "down" })),
          );
        }
      },
      () => {
        setOffices([]);
        setFlashText(t("common.officesUnreadable"));
      },
    );

  const loadAppearance = () =>
    bridge.appearance.get().then(
      (look) => setAppearance(look),
      () => setAppearance(null),
    );

  useEffect(() => {
    void load();
    void loadAppearance();
  }, []);

  /** Rota de launcher com aviso mostra o aviso aqui mesmo; as outras rotas levam à tela delas. */
  const follow = (route: AppRoute) => {
    if (route.page === "launcher") setFlashText(route.notice ?? null);
    else navigate(routePath(route));
  };

  const run = async (action: () => Promise<AppRoute>) => {
    setFlashText(null);
    setBusy(true);
    try {
      follow(await action());
    } catch {
      setFlashText(t("launcher.err.generic"));
    } finally {
      setBusy(false);
    }
  };

  const stopHost = async () => {
    setFlashText(null);
    try {
      setHost(await bridge.host.stop());
    } catch {
      setFlashText(t("launcher.err.stop"));
    }
  };

  const forget = async (office: OfficeSummary) => {
    setFlashText(null);
    try {
      await bridge.offices.forget(office.id);
    } catch {
      setFlashText(t("launcher.err.forget"));
    }
    await load();
  };

  const submitChange = async (event: Event, office: OfficeSummary) => {
    event.preventDefault();
    setFlashText(null);
    try {
      const result = await bridge.offices.changeAddress(office.id, newAddress);
      if (result.ok) {
        setChanging(null);
        await load();
      } else setFlashText(result.error);
    } catch {
      setFlashText(t("launcher.err.change"));
    }
  };

  const submitInvite = (event: Event) => {
    event.preventDefault();
    void run(() => bridge.invites.open(invite));
  };

  const submitAddress = (event: Event) => {
    event.preventDefault();
    void run(() => bridge.offices.add(address));
  };

  // Sair de uma tela interna no meio de uma troca de endereço não deixa o formulário escondido para depois.
  const back = () => {
    setChanging(null);
    setView("inicio");
  };

  const menu = launcherMenu(offices ?? [], { hasHost: host?.created === true });
  const continueOffice = offices?.find((office) => office.id === menu.continueId) ?? null;
  // O menu só aparece com a lista e o status do host lidos: antes, quem volta veria o menu da primeira vez por um instante.
  const mine = mineNote(host, hostFailed);

  const inviteForm = (
    <form class="launcher-form" onSubmit={submitInvite}>
      <label>
        {t("launcher.inviteLink")}
        <input value={invite} onInput={(e) => setInvite(e.currentTarget.value)} autocapitalize="none" spellcheck={false} required />
      </label>
      {/* "Entrar com o convite" como nome: na tela Escritórios há também os "Entrar em <endereço>". */}
      <button type="submit" class="wf-primary" aria-label={t("launcher.enterWithInvite")} disabled={busy}>
        {t("launcher.enter")}
      </button>
    </form>
  );
  const addressForm = (
    <form class="launcher-form" onSubmit={submitAddress}>
      <label>
        {t("launcher.address")}
        <input value={address} onInput={(e) => setAddress(e.currentTarget.value)} autocapitalize="none" spellcheck={false} required />
      </label>
      <button type="submit" class="wf-primary" disabled={busy}>
        {t("launcher.continue")}
      </button>
    </form>
  );

  return (
    <main class="launcher">
      <header class="launcher-head">
        <h1>
          <Logo size={48} />
        </h1>
      </header>
      <div class="launcher-avisos">
        <UpdateNotice />
        {flash && (
          <p class="launcher-aviso" role="alert">
            {flash}
          </p>
        )}
      </div>
      <div class="launcher-corpo">
        <Stage appearance={appearance ?? fallback} name={stageName(offices ?? [], menu.continueId)} />
        <div class="launcher-lado">
          {view === "inicio" && offices !== null && mine !== null && (
            <HomeMenu
              menu={menu}
              continueHost={continueOffice?.host ?? null}
              mine={mine}
              busy={busy}
              onContinue={() => continueOffice && void run(() => bridge.offices.open(continueOffice.id))}
              onOffices={() => setView("escritorios")}
              onMine={() => setView("meu")}
              onCustomize={() => setCustomizing(true)}
              onCreate={() => navigate("/host")}
              inviteForm={inviteForm}
              addressForm={addressForm}
            />
          )}
          {view === "escritorios" && (
            <OfficesView
              offices={offices?.filter((office) => !office.hosted) ?? []}
              reach={reach}
              busy={busy}
              changing={changing}
              newAddress={newAddress}
              onBack={back}
              onEnter={(id) => void run(() => bridge.offices.open(id))}
              onForget={(office) => void forget(office)}
              onStartChange={(office) => {
                setNewAddress("");
                setChanging(office.id);
              }}
              onCancelChange={() => setChanging(null)}
              onNewAddress={setNewAddress}
              onSubmitChange={(event, office) => void submitChange(event, office)}
              inviteForm={inviteForm}
              addressForm={addressForm}
            />
          )}
          {view === "meu" && (
            <MineView
              host={host}
              busy={busy}
              flash={flash}
              onBack={back}
              onEnter={() => void run(() => bridge.host.enter())}
              onStop={() => void stopHost()}
              onConfigure={() => navigate("/host")}
            />
          )}
        </div>
      </div>
      <footer class="launcher-rodape">
        <button type="button" class="launcher-link" onClick={() => void bridge.diagnostic.export()}>
          {t("launcher.export")}
        </button>
        <button type="button" class="launcher-link" onClick={() => setCredits(true)}>
          {t("launcher.credits")}
        </button>
        {/* A troca de idioma (#39): vale para o app inteiro e fica salva. */}
        <span class="launcher-idiomas" role="group" aria-label={t("launcher.language")}>
          <button type="button" class="launcher-link" aria-pressed={lang() === "en"} onClick={() => chooseLanguage("en")}>
            English
          </button>
          <span aria-hidden="true">|</span>
          <button type="button" class="launcher-link" aria-pressed={lang() === "pt-BR"} onClick={() => chooseLanguage("pt-BR")}>
            Português
          </button>
        </span>
        <span class="launcher-versao">v{__APP_VERSION__}</span>
      </footer>
      {credits && <CreditsModal onClose={() => setCredits(false)} />}
      {customizing && (
        <CustomizeModal
          putOffice={null}
          fallback={fallback}
          onClose={() => {
            setCustomizing(false);
            void loadAppearance();
          }}
        />
      )}
    </main>
  );
}
