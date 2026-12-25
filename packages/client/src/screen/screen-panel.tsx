import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { Modal } from "../office/modal";
import { Toast, useToast } from "../office/toast";
import { Icon } from "../theme/icon";
import type { IconName } from "../theme/icons";
import { PostIt } from "../theme/postit";
import type { ScreenController } from "./controller";
import "./screen.css";

/** A imagem é uma só: quem está na frente a pega emprestada. */
function Picture({ screen }: { screen: ScreenController }) {
  const box = useRef<HTMLSpanElement>(null);
  const { picture } = screen;
  useLayoutEffect(() => {
    box.current?.replaceChildren(picture);
    // Fora da página por um instante, o vídeo pausa.
    if (picture instanceof HTMLVideoElement && picture.srcObject) void picture.play().catch(() => {});
  }, [picture]);
  return <span class="screen-picture" ref={box} />;
}

function Small({ label, paper = "escuro-2", onClick, children }: { label: string; paper?: "azul" | "vermelho" | "escuro-2"; onClick: () => void; children: ComponentChildren }) {
  return (
    <PostIt paper={paper} size="pequeno" class="wf-botao" label={label} hint={null} onClick={onClick}>
      {children}
    </PostIt>
  );
}

/** Um botão dentro do quadro: só o desenho, com o nome ao passar o mouse. */
function Tool({ icon, label, danger = false, onClick }: { icon: IconName; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" class={danger ? "screen-tool is-danger" : "screen-tool"} aria-label={label} onClick={onClick}>
      <Icon name={icon} size={18} />
      <span class="screen-tip" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}

/** O quadro do canto (#118): a miniatura desfocada até a pessoa pedir para assistir; depois a imagem, com os botões dentro. Quem compartilha vê ali a própria cópia. */
export function ScreenPanel({ screen, width, right, canStop, onOpenFull }: { screen: ScreenController; width: number; right: number | null; canStop: boolean; onOpenFull: () => void }) {
  /** Dois cliques no convite só começam a assistir: para abrir a tela cheia, o primeiro já tem de ser na imagem. */
  const onPicture = useRef(false);
  const { tile, view } = screen;
  if (!tile) return null;
  const { own, name, preview } = tile;
  return (
    <section
      class={right === null ? "screen-panel" : "screen-panel is-beside"}
      aria-label={own ? t("screen.own") : t("screen.of", { name })}
      style={{ width: `${width}px`, ...(right === null ? {} : { right: `${right}px` }) }}
      onClickCapture={(event) => {
        if (event.detail === 1) onPicture.current = view === "playing";
      }}
    >
      {preview && <img class="screen-blur" src={preview} alt="" draggable={false} />}
      {view === "playing" ? (
        <div key="live" class="screen-live" onDblClick={() => onPicture.current && onOpenFull()}>
          <Picture screen={screen} />
        </div>
      ) : view === "mirror" ? (
        <div key="mirror" class="screen-mirror" role="alert">
          <p>{t("screen.mirror")}</p>
          <div>
            <Small label={t("screen.mirrorGo")} onClick={() => screen.acceptMirror()}>
              {t("screen.mirrorGo")}
            </Small>
            <Small label={t("screen.stopSharing")} paper="vermelho" onClick={() => screen.stop()}>
              {t("app.sharing.stop")}
            </Small>
          </div>
          <Tool icon="fechar" label={t("common.close")} onClick={() => screen.setWatching(false)} />
        </div>
      ) : (
        <button type="button" class="screen-invite" onClick={() => screen.setWatching(true)}>
          <span>{t(own ? "screen.watchOwn" : "screen.watch")}</span>
        </button>
      )}
      {!own && <span class={view === "playing" ? "screen-name is-quiet" : "screen-name"}>{name}</span>}
      {view !== "mirror" && (
        <div key="tools" class="screen-tools">
          {canStop && !own && <Tool icon="monitorBarrado" label={t("screen.stopOther", { name })} danger onClick={() => screen.stopOther()} />}
          {view === "playing" && (
            <>
              <Tool icon="olhoBarrado" label={t("screen.stopWatching")} onClick={() => screen.setWatching(false)} />
              <Tool icon="expandir" label={t("screen.openFull")} onClick={onOpenFull} />
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** Na tela cheia, o ponteiro parado por este tempo some. */
const IDLE_MS = 3_000;

function useIdle(ms: number): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), ms);
    };
    wake();
    const events = ["pointermove", "pointerdown", "keydown"] as const;
    for (const event of events) addEventListener(event, wake, true);
    return () => {
      clearTimeout(timer);
      for (const event of events) removeEventListener(event, wake, true);
    };
  }, [ms]);
  return idle;
}

/** Enche o monitor; sem dar, a imagem enche a janela do app. */
function useFullscreen(onLeave: () => void): void {
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    let open = true;
    const exit = () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
    // O Esc da tela cheia é do Chromium: a página só fica sabendo que ela acabou.
    const onChange = () => {
      if (!document.fullscreenElement) leave.current();
    };
    document.addEventListener("fullscreenchange", onChange);
    document.documentElement.requestFullscreen().then(
      () => open || exit(),
      () => {},
    );
    return () => {
      open = false;
      document.removeEventListener("fullscreenchange", onChange);
      exit();
    };
  }, []);
}

/** A tela cheia: só a imagem. Dois cliques, ou Esc, voltam ao quadro. */
export function ScreenFull({ screen, onClose }: { screen: ScreenController; onClose: () => void }) {
  const idle = useIdle(IDLE_MS);
  const { toast, show } = useToast();
  useFullscreen(onClose);
  useEffect(() => show(t("screen.leaveFull")), [show]);
  const { tile } = screen;
  return (
    <Modal title={tile && !tile.own ? t("screen.of", { name: tile.name }) : t("screen.own")} class={idle ? "screen-full is-idle" : "screen-full"} onClose={onClose} actions={<></>}>
      {/* Pelo teclado, Enter também volta. */}
      <button type="button" class="screen-live" aria-label={t("screen.minimize")} onDblClick={onClose} onClick={(event) => event.detail === 0 && onClose()}>
        <Picture screen={screen} />
      </button>
      <Toast toast={toast} class="screen-hint" />
    </Modal>
  );
}

/** Onde o sistema é quem escolhe (Wayland), a faixa pode não ficar por cima: o aviso aparece também aqui (#118). */
export function OwnShareNotice({ screen, viewers }: { screen: ScreenController; viewers: number }) {
  return (
    <div class="notice own-share" role="status">
      <span>{viewers === 0 ? t("app.sharing.none") : viewers === 1 ? t("app.sharing.one") : t("app.sharing.many", { n: viewers })}</span>
      <Small label={t("screen.stopSharing")} paper="azul" onClick={() => screen.stop()}>
        {t("app.sharing.stop")}
      </Small>
    </div>
  );
}
