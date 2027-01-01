import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import type { PageRect } from "../game/office-scene";
import "./map-card.css";

/** A distância até o alvo, onde cabe a ponta, e a folga até as bordas do palco. */
const GAP = 12;
const MARGIN = 8;
/** A ponta não entra no canto arredondado. */
const TIP_INSET = 20;

/**
 * Onde o cartão fica no palco: em cima do alvo ou, sem espaço, embaixo. `tip`: onde a ponta aponta para ele, a partir da esquerda;
 * null quando o cartão é alto demais para os dois lados e fica por cima do alvo.
 */
export function cardSpot(target: PageRect, card: { width: number; height: number }, stage: { width: number; height: number }): { left: number; top: number; tip: number | null; below: boolean } {
  const middle = (target.x0 + target.x1) / 2;
  const left = Math.max(MARGIN, Math.min(middle - card.width / 2, stage.width - MARGIN - card.width));
  const above = target.y0 - GAP - card.height;
  const below = above < MARGIN;
  const beside = below ? target.y1 + GAP : above;
  const top = Math.max(MARGIN, Math.min(beside, stage.height - MARGIN - card.height));
  return { left, top, tip: top === beside ? Math.max(TIP_INSET, Math.min(middle - left, card.width - TIP_INSET)) : null, below };
}

/** Um cartão preso a algo do mapa: o aparelho de som (#125), a TV da sala (#150) ou o painel de números (#176). O Esc ou um clique fora dele o fecha. */
export function MapCard({ class: name, label, rect, onClose, children }: { class: string; label: string; /** O alvo em coordenadas da página; null sem ele na cena. */ rect(): PageRect | null; onClose(): void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  const live = useRef({ rect, onClose });
  live.current = { rect, onClose };

  // O alvo anda na tela com a câmera e o zoom: o cartão o segue quadro a quadro.
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const card = box.current;
      const stage = card?.offsetParent?.getBoundingClientRect();
      const target = live.current.rect();
      if (card && stage) card.style.setProperty("--palco", `${stage.height}px`);
      if (!card || !stage || !target) return;
      const at = cardSpot({ x0: target.x0 - stage.left, y0: target.y0 - stage.top, x1: target.x1 - stage.left, y1: target.y1 - stage.top }, { width: card.offsetWidth, height: card.offsetHeight }, stage);
      card.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`;
      if (at.tip !== null) card.style.setProperty("--ponta", `${Math.round(at.tip)}px`);
      card.classList.toggle("is-embaixo", at.below);
      card.classList.toggle("is-sem-ponta", at.tip === null);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    // Antes de todos: o Esc fecha só o cartão, e não abre a pausa.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector(".modal")) return;
      event.preventDefault();
      event.stopPropagation();
      live.current.onClose();
    };
    // O clique no próprio alvo é da cena: ele fecha o que abriu.
    const onDown = (event: PointerEvent) => {
      if (box.current?.contains(event.target as Node)) return;
      const target = event.target instanceof HTMLCanvasElement ? live.current.rect() : null;
      if (target && event.clientX >= target.x0 && event.clientX < target.x1 && event.clientY >= target.y0 && event.clientY < target.y1) return;
      live.current.onClose();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, []);

  return (
    <div class={`mapa-cartao ${name}`} ref={box} role="group" aria-label={label}>
      {children}
    </div>
  );
}
