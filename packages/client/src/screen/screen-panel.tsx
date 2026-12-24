import type { ScreenShare } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { Modal } from "../office/modal";
import { PostIt } from "../theme/postit";
import type { ScreenController } from "./controller";
import "./screen.css";

/** A imagem é uma só: quem está na frente a pega emprestada. */
function useImage(screen: ScreenController) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    box.current?.append(screen.canvas);
  }, [screen]);
  return box;
}

function Small({ label, paper = "escuro-2", onClick, children }: { label: string; paper?: "azul" | "escuro-2"; onClick: () => void; children: ComponentChildren }) {
  return (
    <PostIt paper={paper} size="pequeno" class="wf-botao" label={label} hint={null} onClick={onClick}>
      {children}
    </PostIt>
  );
}

/** Quem assiste (#118): a tela pequena, no canto. */
export function ScreenPanel({ screen, share, width, right, canStop, onEnlarge }: { screen: ScreenController; share: ScreenShare; width: number; right: number | null; canStop: boolean; onEnlarge: () => void }) {
  const box = useImage(screen);
  const title = t("screen.of", { name: share.name });
  return (
    <section class={right === null ? "screen-panel" : "screen-panel is-beside"} aria-label={title} style={{ width: `${width}px`, ...(right === null ? {} : { right: `${right}px` }) }}>
      <header class={canStop ? "is-crowded" : undefined}>
        <h2>{title}</h2>
        <Small label={t("screen.enlarge")} paper="azul" onClick={onEnlarge}>
          {t("screen.enlarge")}
        </Small>
        <Small label={t("screen.hide")} onClick={() => screen.setHidden(true)}>
          {t("screen.hide")}
        </Small>
        {canStop && (
          <Small label={t("screen.stopOther", { name: share.name })} onClick={() => screen.stopOther()}>
            {t("app.sharing.stop")}
          </Small>
        )}
      </header>
      <div class="screen-frame" ref={box} />
    </section>
  );
}

/** Escondida: não chega nada, e este botão traz de volta. */
export function ScreenHidden({ screen, share, right }: { screen: ScreenController; share: ScreenShare; right: number | null }) {
  const label = t("screen.show", { name: share.name });
  return (
    <div class={right === null ? "screen-hidden" : "screen-hidden is-beside"} style={right === null ? undefined : { right: `${right}px` }}>
      <Small label={label} paper="azul" onClick={() => screen.setHidden(false)}>
        {label}
      </Small>
    </div>
  );
}

const PAN_STEP = 60;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** A tela enchendo a janela do app; em tamanho real, arrastar ou as setas movem. */
export function ScreenLarge({ screen, share, canStop, onClose }: { screen: ScreenController; share: ScreenShare; canStop: boolean; onClose: () => void }) {
  const box = useImage(screen);
  const [real, setReal] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  // Em tamanho real as setas movem a imagem, em vez de andar entre os botões do modal; Enter ali mesmo volta a caber na janela.
  useEffect(() => {
    if (!real) return;
    const onKey = (event: KeyboardEvent) => {
      const step = ARROWS[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      box.current?.scrollBy(step[0] * PAN_STEP, step[1] * PAN_STEP);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [real, box]);
  const sizeLabel = t(real ? "screen.fit" : "screen.realSize");
  return (
    <Modal
      title={t("screen.of", { name: share.name })}
      class="screen-large"
      wide
      onClose={onClose}
      actions={
        <>
          {/* O primeiro botão recebe o foco ao abrir: nunca o "Parar" da tela de outra pessoa. */}
          <Small label={sizeLabel} onClick={() => setReal(!real)}>
            {sizeLabel}
          </Small>
          {canStop && (
            <Small label={t("screen.stopOther", { name: share.name })} onClick={() => screen.stopOther()}>
              {t("app.sharing.stop")}
            </Small>
          )}
          <Small label={t("screen.shrink")} paper="azul" onClick={onClose}>
            {t("screen.shrink")}
          </Small>
        </>
      }
    >
      <div
        class={real ? "screen-frame is-real" : "screen-frame"}
        // Um ponto da tela mostrada em cada ponto deste monitor.
        style={{ "--screen-zoom": String(1 / devicePixelRatio) }}
        ref={box}
        onPointerDown={(event) => {
          if (!real || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          event.currentTarget.scrollBy(drag.current.x - event.clientX, drag.current.y - event.clientY);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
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
