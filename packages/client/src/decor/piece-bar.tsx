import { itemOf, turned } from "@workforces/protocol";
import { useLayoutEffect, useRef } from "preact/hooks";
import type { OfficeScene } from "../game/office-scene";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { barSpot } from "./bar-spot";
import type { Draft } from "./draft";
import { PieceImage } from "./piece-image";

/** A folga da barra até as bordas do palco. */
const MARGIN = 8;

/** Ao lado da peça na mão (#127): as cores (ou os desenhos), girar e tirar, e por que ela não pode ficar ali. */
export function PieceBar({ draft, scene, bottom }: { draft: Draft; scene: () => OfficeScene | null; /** O que a bandeja cobre embaixo. */ bottom: number }) {
  const bar = useRef<HTMLDivElement>(null);
  const why = useRef<HTMLParagraphElement>(null);
  const { held } = draft;

  // A peça anda com o mouse, as setas, a câmera e o zoom: as duas a seguem quadro a quadro.
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const piece = scene()?.heldRect();
      const stage = why.current?.offsetParent?.getBoundingClientRect();
      if (!piece || !stage || !why.current) return;
      const sizeOf = (element: HTMLElement | null) => ({ width: element?.offsetWidth ?? 0, height: element?.offsetHeight ?? 0 });
      const spot = barSpot(
        { x0: piece.x0 - stage.left, y0: piece.y0 - stage.top, x1: piece.x1 - stage.left, y1: piece.y1 - stage.top },
        sizeOf(bar.current),
        why.current.textContent ? sizeOf(why.current) : null,
        { left: MARGIN, right: stage.width - MARGIN, top: MARGIN, bottom: stage.height - bottom - MARGIN },
      );
      for (const [element, at] of [[bar.current, spot.bar], [why.current, spot.note]] as const) {
        if (element) element.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`;
      }
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [scene, bottom]);

  const place = held && !held.following ? itemOf(held.piece.sprite) : null;
  const variants = place ? place.item.turns[place.turn]! : [];
  return (
    <>
      {held && place && (
        <div class="decor-barra" ref={bar} role="group" aria-label={t(`decor.item.${place.item.id}`)}>
          {variants.length > 1 && (
            <div class={draft.stays ? "decor-opcoes decor-aparelhos" : "decor-opcoes"}>
              {variants.map(({ color, sprite, swatch }, index) => {
                const label = t("decor.variant", { n: index + 1, total: variants.length });
                return (
                  <button key={color} type="button" class={swatch ? "decor-cor" : "decor-desenho"} title={label} aria-label={label} aria-pressed={color === place.color} style={swatch && { background: swatch }} onClick={() => draft.recolor(color)}>
                    {!swatch && <PieceImage sprite={sprite} width={40} height={34} />}
                  </button>
                );
              })}
              {draft.stays && <p>{t("decor.problem.stays")}</p>}
            </div>
          )}
          {turned(held.piece.sprite) !== null && (
            <PostIt paper="escuro-2" size="pequeno" label={t("decor.turn")} onClick={() => draft.turn()}>
              <Icon name="girar" size={20} />
            </PostIt>
          )}
          {!draft.stays && (
            <PostIt paper="vermelho" size="pequeno" label={t("decor.remove")} onClick={() => draft.remove()}>
              <Icon name="lixeira" size={20} />
            </PostIt>
          )}
        </div>
      )}
      <p class="decor-motivo" ref={why} role="status">
        {held?.problem && t(`decor.problem.${held.problem}`)}
      </p>
    </>
  );
}
