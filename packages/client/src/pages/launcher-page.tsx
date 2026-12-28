import type { Appearance, AppRoute, Occupancy, OfficeSummary } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { CustomizeModal } from "../customize/customize-modal";
import { setNextView, takeFlash, takeNextView } from "../flash";
import { navigate, routePath } from "../router";
import { CreditsModal } from "../credits/credits-modal";
import { NewsModal } from "../news/news-modal";
import { DEFAULT_PORT, displayName, joinAddress } from "../address";
import { t } from "../i18n";
import { PostIt } from "../theme/postit";
import { useHostStatus } from "./host-page";
import { AddressFields } from "./launcher/address-fields";
import { LauncherFrame } from "./launcher/frame";
import { HomeMenu } from "./launcher/home-menu";
import { MenuExtras } from "./launcher/menu-extras";
import { launcherMenu, mineNote, stageName, type Reach } from "./launcher/launcher-menu";
import { randomAppearance } from "../customize/options";
import { MineView } from "./launcher/mine-view";
import { OfficesView } from "./launcher/offices-view";
import { RemoveOfficeModal } from "./launcher/remove-office-modal";

type View = "inicio" | "escritorios" | "meu";

/**
 * A tela inicial (spec 9): o logo, o palco com a personagem e, à direita, o menu de post-its ou uma das telas internas
 * (Escritórios, Meu escritório). O que acontece por trás (host, diagnóstico) é o de sempre.
 */
export function LauncherPage() {
  const [offices, setOffices] = useState<OfficeSummary[] | null>(null);
  const [reach, setReach] = useState<Record<string, Reach>>({});
  /** A lotação de cada escritório da lista (#70); ausente ou null: sem informação (fora do ar, escritório antigo). */
  const [occupancy, setOccupancy] = useState<Record<string, Occupancy | null>>({});
  const [flash, setFlashText] = useState<string | null>(() => takeFlash());
  const [customizing, setCustomizing] = useState(false);
  const [credits, setCredits] = useState(false);
  const [news, setNews] = useState(false);
  /** A confirmação de apagar o escritório deste computador (#164). */
  const [removing, setRemoving] = useState(false);
  const [ip, setIp] = useState("");
  const [port, setPort] = useState(DEFAULT_PORT);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState<string | null>(null);
  const [newIp, setNewIp] = useState("");
  const [newPort, setNewPort] = useState(DEFAULT_PORT);
  const [view, setView] = useState<View>(() => takeNextView() ?? "inicio");
  useEffect(() => bridge.update.check(), [view]);
  const [appearance, setAppearance] = useState<Appearance | null>(null);
  /** O nome do perfil (#49): é o que aparece sob o personagem, o mesmo em todo escritório. */
  const [profileName, setProfileName] = useState<string | null>(null);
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
            (result) => {
              setReach((current) => ({ ...current, [office.id]: result.up ? "up" : "down" }));
              setOccupancy((current) => ({ ...current, [office.id]: result.up ? result.occupancy : null }));
              // O nome que ele informou agora vale para o que aparece, sem esperar a próxima leitura da lista.
              if (result.up) setOffices((current) => current?.map((entry) => (entry.id === office.id ? { ...entry, name: result.name } : entry)) ?? null);
            },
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
    Promise.all([
      bridge.appearance.get().then(
        (look) => setAppearance(look),
        () => setAppearance(null),
      ),
      bridge.name.get().then(
        (name) => setProfileName(name),
        () => setProfileName(null),
      ),
    ]);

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
      // Com o escritório deste computador aberto, desligar manda o app à tela inicial e ela renasce: volta em Meu escritório.
      // Só nesse caso: a vista guardada é entregue quando a tela renasce, que pode ser depois de o desligar responder.
      if ((await bridge.offices.current())?.hosted) setNextView("meu");
      setHost(await bridge.host.stop());
    } catch {
      setFlashText(t("launcher.err.stop"));
    }
  };

  /** Apaga o escritório deste computador (#164), já confirmado: o menu volta a oferecer "Criar escritório". */
  const removeHost = async () => {
    setRemoving(false);
    setFlashText(null);
    setBusy(true);
    try {
      const result = await bridge.host.remove();
      if (!result.ok) return setFlashText(result.error);
      setHost(result.status);
      setView("inicio");
      await load();
    } catch {
      setFlashText(t("host.err.remove"));
    } finally {
      setBusy(false);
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
    // O aviso é do app, no idioma dele: a bolha nativa do Chromium vinha no idioma do sistema (#17).
    if (newIp.trim() === "") return setFlashText(t("launcher.err.noIp"));
    setFlashText(null);
    try {
      const result = await bridge.offices.changeAddress(office.id, joinAddress(newIp, newPort));
      if (result.ok) {
        setChanging(null);
        await load();
      } else setFlashText(result.error);
    } catch {
      setFlashText(t("launcher.err.change"));
    }
  };

  const submitAddress = (event: Event) => {
    event.preventDefault();
    if (ip.trim() === "") return setFlashText(t("launcher.err.noIp"));
    void run(() => bridge.offices.add(joinAddress(ip, port)));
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

  const addressForm = (
    <form class="launcher-form" onSubmit={submitAddress}>
      <AddressFields ip={ip} port={port} onIp={setIp} onPort={setPort} />
      <PostIt submit paper="amarelo" size="pequeno" class="wf-botao" label={t("launcher.continue")} hint={null} disabled={busy}>
        {t("launcher.continue")}
      </PostIt>
    </form>
  );

  return (
    <LauncherFrame
      stage={{ appearance: appearance ?? fallback, name: profileName ?? stageName(offices ?? [], menu.continueId) }}
      // Porta ocupada em Meu escritório: o quadro "Usar outra porta" já diz isso; o aviso do topo repetiria a frase.
      flash={view === "meu" && host?.portBusy && flash === host.error ? null : flash}
      after={
        <>
          {credits && <CreditsModal onClose={() => setCredits(false)} />}
          {removing && <RemoveOfficeModal onConfirm={() => void removeHost()} onClose={() => setRemoving(false)} />}
          {news && <NewsModal since={null} current={__APP_VERSION__} action={t("common.close")} onClose={() => setNews(false)} />}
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
        </>
      }
    >
      {view === "inicio" && offices !== null && mine !== null && (
        <HomeMenu
          menu={menu}
          continueHost={continueOffice ? displayName(continueOffice) : null}
          mine={mine}
          busy={busy}
          onContinue={() => continueOffice && void run(() => bridge.offices.open(continueOffice.id))}
          onOffices={() => setView("escritorios")}
          onMine={() => setView("meu")}
          onCustomize={() => setCustomizing(true)}
          onCreate={() => navigate("/host")}
          addressForm={addressForm}
          extras={<MenuExtras onNews={() => setNews(true)} onCredits={() => setCredits(true)} />}
        />
      )}
      {view === "escritorios" && (
        <OfficesView
          offices={offices?.filter((office) => !office.hosted) ?? []}
          reach={reach}
          occupancy={occupancy}
          busy={busy}
          changing={changing}
          changeFields={<AddressFields ip={newIp} port={newPort} onIp={setNewIp} onPort={setNewPort} />}
          onBack={back}
          onEnter={(id) => void run(() => bridge.offices.open(id))}
          onForget={(office) => void forget(office)}
          onStartChange={(office) => {
            setNewIp("");
            setNewPort(DEFAULT_PORT);
            setChanging(office.id);
          }}
          onCancelChange={() => setChanging(null)}
          onSubmitChange={(event, office) => void submitChange(event, office)}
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
          onUseAnotherPort={() => void run(() => bridge.host.useAnotherPort())}
          onRemove={() => setRemoving(true)}
        />
      )}
    </LauncherFrame>
  );
}
