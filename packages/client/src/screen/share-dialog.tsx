import type { AppBridge, ScreenPlace, ScreenSource } from "@workforces/protocol";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { Modal } from "../office/modal";
import { PostIt } from "../theme/postit";
import type { ScreenController, StartFailure } from "./controller";

type Listing = "loading" | "system" | ScreenSource[];

/** Escolher o que mostrar (#118), sempre com o aviso à vista. */
export function ShareDialog({ bridge, screen, place, deskOpen, onClose }: { bridge: AppBridge["screen"]; screen: ScreenController; place: ScreenPlace; deskOpen: boolean; onClose: () => void }) {
  const [listing, setListing] = useState<Listing>("loading");
  const [chosen, setChosen] = useState<string | null>(null);
  const [failure, setFailure] = useState<Exclude<StartFailure, "cancelled"> | null>(null);
  const [starting, setStarting] = useState(false);
  const open = useRef(true);
  const load = useCallback(async () => {
    setListing("loading");
    setChosen(null);
    const next = await bridge
      .picker()
      .then((picker): Listing | Promise<Listing> => (picker === "system" ? picker : bridge.sources()))
      .catch((): Listing => []);
    if (open.current) setListing(next);
  }, [bridge]);
  useEffect(() => {
    void load();
    return () => {
      open.current = false;
    };
  }, [load]);

  const share = async () => {
    setFailure(null);
    setStarting(true);
    const result = await screen.start(place, listing === "system" ? null : chosen);
    if (!open.current) return;
    setStarting(false);
    if (result === null) return onClose();
    if (result === "cancelled") return;
    setFailure(result);
    // A janela escolhida pode ter fechado: a lista de antes já não vale.
    if (result === "capture" && listing !== "system") void load();
  };
  const close = () => {
    if (starting) screen.stop();
    onClose();
  };
  const system = listing === "system";
  const screens = Array.isArray(listing) ? listing.filter(({ kind }) => kind === "screen") : [];
  const go = t(system ? "screen.choose" : "screen.go");
  return (
    <Modal title={t("screen.title")} class="share-dialog" onClose={close}>
      <p class="share-who">
        {t(place.kind === "room" ? "screen.roomSees" : "screen.deskSees")} {deskOpen && t("screen.deskOpen")}
      </p>
      <p class="share-warning">{t("screen.warning")}</p>
      {listing === "loading" && (
        <p class="share-empty" role="status">
          {t("common.loading")}
        </p>
      )}
      {Array.isArray(listing) && listing.length === 0 && (
        <div class="share-empty">
          <p>{t("screen.nothing")}</p>
          <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("common.tryAgain")} hint={null} onClick={() => void load()}>
            {t("common.tryAgain")}
          </PostIt>
        </div>
      )}
      {Array.isArray(listing) && listing.length > 0 && (
        <div class="share-list">
          {listing.map((source) => {
            const name = source.kind === "screen" ? t("screen.whole", { n: screens.indexOf(source) + 1 }) : t("screen.window", { name: source.name });
            return (
              <button key={source.id} type="button" class="share-source" aria-pressed={chosen === source.id} title={name} disabled={starting} onClick={() => setChosen(source.id)}>
                <span class="share-thumb">
                  <img src={source.thumbnail} alt="" draggable={false} />
                </span>
                <span class="share-name">{name}</span>
              </button>
            );
          })}
        </div>
      )}
      {failure !== null && (
        <p class="share-failure" role="alert">
          {t(failure === "capture" ? "screen.failed" : failure === "notHere" ? "screen.onlyHere" : failure === "busy" ? "screen.busy" : "screen.noConnection")}
        </p>
      )}
      <div class="customize-actions">
        <PostIt paper="escuro-2" size="grande" class="cz-acao" label={t("common.cancel")} hint={null} onClick={close}>
          {t("common.cancel")}
        </PostIt>
        <PostIt paper="amarelo" size="grande" class="cz-acao" label={go} hint={null} disabled={starting || (!system && chosen === null)} onClick={() => void share()}>
          {go}
        </PostIt>
      </div>
    </Modal>
  );
}
