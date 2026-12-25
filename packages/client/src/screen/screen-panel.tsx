import type { ScreenShare } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { Modal } from "../office/modal";
import { PostIt } from "../theme/postit";
import type { ScreenController } from "./controller";
import "./screen.css";

/** A imagem é uma só: quem está na frente a pega emprestada. */
function Picture({ screen }: { screen: ScreenController }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    box.current?.append(screen.canvas);
  }, [screen]);
  return <span class="screen-picture" ref={box} />;
}

function Small({ label, paper = "escuro-2", onClick, children }: { label: string; paper?: "azul" | "vermelho" | "escuro-2"; onClick: () => void; children: ComponentChildren }) {
  return (
    <PostIt paper={paper} size="pequeno" class="wf-botao" label={label} hint={null} onClick={onClick}>
      {children}
    </PostIt>
  );
}

/** O quadro do canto (#118): cinza até a pessoa pedir para assistir; depois, só a imagem, e dois cliques abrem a tela cheia. */
export function ScreenPanel({ screen, share, width, right, onOpenFull }: { screen: ScreenController; share: ScreenShare; width: number; right: number | null; onOpenFull: () => void }) {
  const { watching } = screen;
  /** Os dois cliques de quem começou a assistir não abrem também a tela cheia. */
  const justStarted = useRef(false);
  const label = watching ? t("screen.openFull") : t("screen.watch", { name: share.name });
  return (
    <section class={right === null ? "screen-panel" : "screen-panel is-beside"} aria-label={t("screen.of", { name: share.name })} style={{ width: `${width}px`, ...(right === null ? {} : { right: `${right}px` }) }}>
      <button
        type="button"
        class={watching ? "screen-frame" : "screen-frame is-off"}
        aria-label={label}
        title={watching ? label : undefined}
        onClick={(event) => {
          if (!watching) {
            justStarted.current = event.detail > 0;
            screen.setWatching(true);
          } else if (event.detail === 0) onOpenFull(); // pelo teclado
          else if (event.detail === 1) justStarted.current = false;
        }}
        onDblClick={() => {
          if (watching && !justStarted.current) onOpenFull();
        }}
      >
        {watching ? <Picture screen={screen} /> : <span class="screen-invite">{label}</span>}
      </button>
    </section>
  );
}

/** Sem o mouse mexer por este tempo, os botões da tela cheia somem. */
const BAR_MS = 3_000;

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

/** A tela cheia: só a imagem, com os botões embaixo. Esc é o mesmo que "Minimizar". */
export function ScreenFull({ screen, share, canStop, onClose }: { screen: ScreenController; share: ScreenShare; canStop: boolean; onClose: () => void }) {
  const idle = useIdle(BAR_MS);
  useFullscreen(onClose);
  return (
    <Modal
      title={t("screen.of", { name: share.name })}
      class={idle ? "screen-full is-idle" : "screen-full"}
      onClose={onClose}
      actions={
        <>
          {/* O primeiro botão recebe o foco ao abrir: o que não perde nada. */}
          <Small label={t("screen.minimize")} paper="azul" onClick={onClose}>
            {t("screen.minimize")}
          </Small>
          <Small
            label={t("screen.stopWatching")}
            onClick={() => {
              screen.setWatching(false);
              onClose();
            }}
          >
            {t("screen.stopWatching")}
          </Small>
          {canStop && (
            <Small label={t("screen.stopOther", { name: share.name })} paper="vermelho" onClick={() => screen.stopOther()}>
              {t("screen.stopOther", { name: share.name })}
            </Small>
          )}
        </>
      }
    >
      <Picture screen={screen} />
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
