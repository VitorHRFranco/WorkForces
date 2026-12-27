import { DECOR_CATEGORIES, DECOR_ITEMS, MAX_DECOR, categoryKey, itemKey, itemOf, type DecorCategory, type DecorItem } from "@workforces/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { OfficeScene } from "../game/office-scene";
import { t } from "../i18n";
import { Modal } from "../office/modal";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import type { Paper } from "../theme/postit-class";
import "./decor.css";
import { DECOR_GRID, type Draft } from "./draft";
import { PieceBar } from "./piece-bar";
import { PieceImage } from "./piece-image";

const PAPERS: Record<DecorCategory, Paper> = { plant: "verde", seat: "rosa", table: "laranja", office: "azul", pantry: "amarelo", wall: "roxo", rug: "vermelho" };
const ARROWS: Partial<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Redesenha quando o rascunho muda. */
export function useDraft(draft: Draft): void {
  const [, redraw] = useState(0);
  useLayoutEffect(() => draft.subscribe(() => redraw((n) => n + 1)), [draft]);
}

/** No alto, enquanto a pessoa decora (#127): quantas peças há e o que o mouse faz agora. */
export function DecorTitle({ draft }: { draft: Draft }) {
  useDraft(draft);
  const vars = { count: draft.pieces.length, max: MAX_DECOR };
  return (
    <div class="decor-titulo">
      <h2>{t("decor.title")}</h2>
      <p>{draft.held?.following && draft.held.slot === null ? t("decor.placeHint") : draft.full ? t("decor.full", vars) : t("decor.count", vars)}</p>
    </div>
  );
}

/**
 * A tela de decorar (#127): a bandeja com as peças, embaixo, e a barra da peça na mão. O escritório continua à vista, e a cena cuida do
 * mouse nele. `onLeave`: a pessoa quer sair; quem chama confirma se há o que perder.
 */
export function DecorMode({ draft, scene, saving, keyboard, onSave, onLeave }: { draft: Draft; scene: () => OfficeScene | null; saving: boolean; /** Aberto pelo teclado: o foco começa nas abas. */ keyboard: boolean; onSave(): void; onLeave(): void }) {
  const tray = useRef<HTMLElement>(null);
  const [category, setCategory] = useState<DecorCategory>("seat");
  const [height, setHeight] = useState(0);
  useDraft(draft);

  // A bandeja cobre o mapa embaixo: a cena, a barrinha da voz e os avisos desviam dela.
  useLayoutEffect(() => {
    const element = tray.current!;
    const root = document.documentElement.style;
    const measure = () => {
      setHeight(element.offsetHeight);
      root.setProperty("--wf-bandeja", `${element.offsetHeight}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (keyboard) element.querySelector("button")?.focus();
    return () => {
      observer.disconnect();
      root.removeProperty("--wf-bandeja");
    };
  }, []);
  useLayoutEffect(() => scene()?.decorate(draft, height), [scene, draft, height]);
  useLayoutEffect(() => () => scene()?.decorate(null), [scene]);

  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || document.querySelector(".modal")) return;
      const key = event.key.toLowerCase();
      const arrow = ARROWS[event.key];
      if (event.ctrlKey || event.metaKey) {
        if (event.altKey || (key !== "z" && key !== "y")) return;
        if (key === "y" || event.shiftKey) draft.redo();
        else draft.undo();
      } else if (event.altKey) return;
      else if (event.key === "Escape") {
        if (event.repeat) return;
        if (draft.held) draft.release();
        else onLeaveRef.current();
      } else if (!draft.held) return;
      else if (arrow) {
        const step = event.shiftKey ? 1 : DECOR_GRID;
        draft.nudge(arrow[0] * step, arrow[1] * step);
        scene()?.revealHeld();
      } else if (event.key === "Delete" || event.key === "Backspace") draft.remove();
      else if (key === "r" && !event.repeat) draft.turn();
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [draft, scene]);

  const { held } = draft;
  const fromTray = held?.following && held.slot === null;
  const chosen = held && itemOf(held.piece.sprite)?.item.id;
  const spriteOf = (item: DecorItem) => item.turns[0]![0]!.sprite;
  const take = (item: DecorItem, following: boolean) => {
    const spot = scene()?.decorSpot();
    if (spot) draft.take(spriteOf(item), spot, following);
  };

  /** Arrastar da bandeja direto para o escritório também vale: solta lá, a peça fica; solta fora dele, volta. */
  const pressed = (item: DecorItem) => (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType !== "mouse") return;
    const button = event.currentTarget as HTMLElement;
    let taken = false;
    const onMove = ({ target }: PointerEvent) => {
      if (taken || button.contains(target as Node)) return;
      taken = true;
      take(item, true);
    };
    const onEnd = ({ target }: PointerEvent) => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onEnd);
      if (!taken) return;
      if ((target as Element).closest?.(".game")) draft.drop();
      else draft.release();
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onEnd);
  };

  const action = { paper: "escuro-2", size: "pequeno", hint: null } as const;
  return (
    <>
      <PieceBar draft={draft} scene={scene} bottom={height} />
      <section class="decor-bandeja" ref={tray} aria-label={t("decor.pieces")}>
        <div class="decor-abas" role="group" aria-label={t("decor.pieces")}>
          {DECOR_CATEGORIES.map((id) => (
            <PostIt key={id} paper={id === category ? PAPERS[id] : "escuro-2"} size="pequeno" label={t(categoryKey(id))} hint={null} chosen={id === category} onClick={() => setCategory(id)}>
              {t(categoryKey(id))}
            </PostIt>
          ))}
        </div>
        <div class="decor-linha">
          {/* Chave por aba: cada uma começa do começo da fileira. O aparelho de som é um só, e já está no lounge. */}
          <div key={category} class="decor-pecas" onWheel={(event) => (event.currentTarget.scrollLeft += event.deltaY)}>
            {DECOR_ITEMS.filter((item) => item.category === category && item.id !== "music").map((item) => (
              <PostIt
                key={item.id}
                paper="neutro"
                size="pequeno"
                class="decor-peca"
                label={t(itemKey(item.id))}
                hint={null}
                chosen={chosen === item.id}
                disabled={draft.full}
                onPointerDown={pressed(item)}
                onClick={(event) => {
                  // Pelo teclado não há mouse para seguir: a peça já aparece no escritório, e as setas a levam.
                  if (event.detail === 0) take(item, false);
                  else if (fromTray && chosen === item.id) draft.release();
                  else take(item, true);
                }}
              >
                <PieceImage sprite={spriteOf(item)} width={92} height={62} />
                <b>{t(itemKey(item.id))}</b>
              </PostIt>
            ))}
          </div>
          <div class="decor-acoes">
            <PostIt {...action} label={t("board.undo")} disabled={!draft.canUndo} onClick={() => draft.undo()}>
              <Icon name="desfazer" size={18} />
              {t("board.undo")}
            </PostIt>
            <PostIt {...action} label={t("decor.redo")} disabled={!draft.canRedo} onClick={() => draft.redo()}>
              <Icon name="refazer" size={18} />
              {t("decor.redo")}
            </PostIt>
            <PostIt {...action} label={t("decor.reset")} disabled={draft.isOriginal && !held} onClick={() => draft.reset()}>
              {t("decor.reset")}
            </PostIt>
            <PostIt {...action} label={t("common.cancel")} onClick={onLeave}>
              {t("common.cancel")}
            </PostIt>
            <PostIt {...action} paper="verde" class="decor-salvar" label={t("common.save")} disabled={!draft.ready || saving} onClick={onSave}>
              <Icon name="check" size={18} />
              {t("common.save")}
            </PostIt>
          </div>
        </div>
      </section>
    </>
  );
}

/** Sair com mudanças que ainda não foram salvas (#127). */
export function LeaveDecorModal({ onStay, onLeave }: { onStay(): void; onLeave(): void }) {
  return <Ask title={t("decor.leaveTitle")} body={t("decor.leaveBody")} no={t("decor.leaveNo")} yes={t("decor.leaveYes")} onNo={onStay} onYes={onLeave} />;
}

/** Outra pessoa está decorando (#127): esperar ou assumir a vez dela. */
export function DecorTakenModal({ name, onWait, onTake }: { name: string; onWait(): void; onTake(): void }) {
  return <Ask title={t("decor.takenTitle", { name })} body={t("decor.takenBody", { name })} no={t("decor.wait")} yes={t("decor.take")} onNo={onWait} onYes={onTake} />;
}

function Ask({ title, body, no, yes, onNo, onYes }: { title: string; body: string; no: string; yes: string; onNo(): void; onYes(): void }) {
  return (
    <Modal title={title} onClose={onNo}>
      <p class="claim-desk-body">{body}</p>
      <div class="customize-actions">
        <PostIt paper="escuro-2" size="grande" class="cz-acao" label={no} hint={null} onClick={onNo}>
          {no}
        </PostIt>
        <PostIt paper="amarelo" size="grande" class="cz-acao" label={yes} hint={null} onClick={onYes}>
          {yes}
        </PostIt>
      </div>
    </Modal>
  );
}
