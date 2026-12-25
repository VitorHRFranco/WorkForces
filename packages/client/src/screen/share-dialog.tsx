import type { AppBridge, ScreenPlace, ScreenSource } from "@workforces/protocol";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { Modal } from "../office/modal";
import { PostIt } from "../theme/postit";
import type { ScreenController, StartFailure } from "./controller";

type Listing = "loading" | "system" | ScreenSource[];

const TABS = ["screen", "window"] as const;
type Tab = (typeof TABS)[number];
const LABEL = { screen: "screen.tabScreens", window: "screen.tabWindows" } as const;

/** "window:1234:0" e "window:1234:1" são a mesma janela. */
const sameSource = (a: string, b: string): boolean => a.split(":", 2).join() === b.split(":", 2).join();

/** O ícone ao lado do título: o texto aparece com o mouse em cima, ou com o foco nele. */
function Warning() {
  const id = useId();
  return (
    <span class="share-warning">
      <button type="button" class="share-warning-icon" aria-label={t("screen.warningLabel")} aria-describedby={id}>
        !
      </button>
      <span class="share-warning-text" role="tooltip" id={id}>
        {t("screen.warning")}
      </span>
    </span>
  );
}

/** Escolher o que mostrar (#118): um monitor inteiro, ou a janela de um aplicativo. Com a sua tela no ar, troca ou para. */
export function ShareDialog({ bridge, screen, place, deskOpen, onTaken, onClose }: { bridge: AppBridge["screen"]; screen: ScreenController; place: ScreenPlace; deskOpen: boolean; /** Outra pessoa começou antes. */ onTaken: () => void; onClose: () => void }) {
  const [listing, setListing] = useState<Listing>("loading");
  // Começa nos aplicativos: mostrar só uma janela é o mais seguro.
  const [tab, setTab] = useState<Tab>("window");
  const [chosen, setChosen] = useState<string | null>(null);
  // Desmarcado a cada vez: o som pode ter uma ligação ou um vídeo de outra janela.
  const [sound, setSound] = useState(screen.showing?.sound ?? false);
  const [hasSound, setHasSound] = useState<boolean | null>(null);
  const id = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const [failure, setFailure] = useState<Exclude<StartFailure, "cancelled" | "busy"> | null>(null);
  const [starting, setStarting] = useState(false);
  const open = useRef(true);
  const load = useCallback(async () => {
    setListing("loading");
    setChosen(null);
    const next = await bridge
      .picker()
      .then((picker): Listing | Promise<Listing> => (picker === "system" ? picker : bridge.sources()))
      .catch((): Listing => []);
    if (!open.current) return;
    setListing(next);
    // Trocando: começa do que está no ar.
    const now = screen.showing?.sourceId;
    const current = now && Array.isArray(next) ? next.find(({ id }) => sameSource(id, now)) : undefined;
    if (!current) return;
    setTab(current.kind);
    setChosen(current.id);
  }, [bridge, screen]);
  // O foco começa na aba escolhida, e não no ícone, que abriria o aviso sozinho.
  useLayoutEffect(() => tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(), []);
  useEffect(() => {
    void load();
    void bridge
      .hasSound()
      .catch(() => false)
      .then((has) => open.current && setHasSound(has));
    return () => {
      open.current = false;
    };
  }, [load]);

  const share = async () => {
    setFailure(null);
    setStarting(true);
    const source = listing === "system" ? null : chosen;
    const result = await (screen.sharing ? screen.change(source, sound) : screen.start(place, source, sound));
    if (!open.current) return;
    setStarting(false);
    if (result === null) return onClose();
    if (result === "busy") return onTaken();
    if (result !== "cancelled") setFailure(result);
    // A lista vale para uma escolha só, e a janela pode ter fechado.
    if (listing !== "system") void load();
  };
  const close = () => {
    if (starting) screen.cancel();
    onClose();
  };
  const system = listing === "system";
  const shown = Array.isArray(listing) ? listing.filter(({ kind }) => kind === tab) : [];
  /** O que estava escolhido na outra aba não fica escolhido sem aparecer. */
  const show = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    setChosen(null);
  };
  const { showing } = screen;
  const go = t(system ? "screen.choose" : showing ? "screen.change" : "screen.go");
  /** O que está escolhido já é o que está no ar. */
  const same = showing !== null && showing.sound === sound && showing.sourceId !== null && chosen !== null && sameSource(chosen, showing.sourceId);
  return (
    <Modal title={t("screen.title")} class="share-dialog" badge={<Warning />} onClose={close}>
      <p class="share-who">
        {t(place.kind === "room" ? "screen.roomSees" : "screen.deskSees")} {deskOpen && t("screen.deskOpen")}
      </p>
      {!system && (
        <>
          <div
            class="share-tabs"
            role="tablist"
            aria-label={t("screen.tabs")}
            ref={tabs}
            onKeyDown={(event) => {
              if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || starting) return;
              event.preventDefault();
              const next = tab === "screen" ? "window" : "screen";
              show(next);
              tabs.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
            }}
          >
            {TABS.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                class="share-tab"
                id={`${id}-${name}`}
                data-tab={name}
                aria-selected={name === tab}
                aria-controls={`${id}-lista`}
                tabIndex={name === tab ? 0 : -1}
                disabled={starting}
                onClick={() => show(name)}
              >
                {t(LABEL[name])}
              </button>
            ))}
          </div>
          <div class={tab === "screen" ? "share-list is-screens" : "share-list"} role="tabpanel" id={`${id}-lista`} aria-labelledby={`${id}-${tab}`} key={tab}>
            {listing === "loading" ? (
              <p class="share-empty" role="status">
                {t("common.loading")}
              </p>
            ) : shown.length === 0 ? (
              <div class="share-empty">
                <p>{t(tab === "screen" ? "screen.noMonitor" : "screen.nothing")}</p>
                <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("common.tryAgain")} hint={null} onClick={() => void load()}>
                  {t("common.tryAgain")}
                </PostIt>
              </div>
            ) : (
              shown.map((source, index) => {
                const name = tab === "screen" ? t("screen.monitor", { n: index + 1 }) : source.name;
                return (
                  <button key={source.id} type="button" class="share-source" aria-pressed={chosen === source.id} title={name} disabled={starting} onClick={() => setChosen(source.id)}>
                    <span class="share-thumb">
                      <img src={source.thumbnail} alt="" draggable={false} />
                    </span>
                    <span class="share-name">{name}</span>
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
      {failure !== null && (
        <p class="share-failure" role="alert">
          {t(failure === "capture" ? (sound ? "screen.failedSound" : "screen.failed") : failure === "notHere" ? "screen.onlyHere" : "screen.noConnection")}
        </p>
      )}
      <div class="share-foot">
        <label class={hasSound === false ? "share-sound is-off" : "share-sound"}>
          <input type="checkbox" checked={sound} disabled={hasSound !== true || starting} aria-describedby={`${id}-som`} onChange={(event) => setSound(event.currentTarget.checked)} />
          <span>
            {t("screen.sound")}
            <small id={`${id}-som`}>{t(hasSound === false ? "screen.soundOnly" : "screen.soundHint")}</small>
          </span>
        </label>
        <div class="customize-actions">
          {showing ? (
            <PostIt
              paper="vermelho"
              size="grande"
              class="cz-acao"
              label={t("screen.stopSharing")}
              hint={null}
              onClick={() => {
                screen.stop();
                onClose();
              }}
            >
              {t("app.sharing.stop")}
            </PostIt>
          ) : (
            <PostIt paper="escuro-2" size="grande" class="cz-acao" label={t("common.cancel")} hint={null} onClick={close}>
              {t("common.cancel")}
            </PostIt>
          )}
          <PostIt paper="amarelo" size="grande" class="cz-acao" label={go} hint={null} disabled={starting || (!system && (chosen === null || same))} onClick={() => void share()}>
            {go}
          </PostIt>
        </div>
      </div>
    </Modal>
  );
}
