import { AGENT_LABEL_MAX, AgentLabel, type LocalAgentInfo } from "@workforces/protocol";
import { createPortal } from "preact/compat";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { t } from "../i18n";

/** De qual agente é o menu, e onde o botão direito foi clicado (coordenadas da página). */
export interface AgentMenuTarget {
  agentId: string;
  label: string;
  x: number;
  y: number;
}

/** O espaço que o menu ocupa, para ele não sair da janela. */
const WIDTH = 250;
const HEIGHT = 150;

/**
 * O menu do botão direito num agente seu (#83): renomear e excluir. Só mexe num agente aberto neste computador; nos outros
 * casos os itens ficam apagados, com o motivo.
 */
export function AgentContextMenu({ target, canRename, onClose }: { target: AgentMenuTarget; /** O servidor entende o nome novo. */ canRename: boolean; onClose: () => void }) {
  /** undefined: ainda perguntando ao app. null: não está neste computador. */
  const [local, setLocal] = useState<LocalAgentInfo | null | undefined>(undefined);
  const [view, setView] = useState<"items" | "rename" | "confirm">("items");
  const [draft, setDraft] = useState(target.label);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    let active = true;
    bridge.agents.list().then(
      (list) => active && setLocal(list.find((agent) => agent.agentId === target.agentId) ?? null),
      () => active && setLocal(null),
    );
    return () => {
      active = false;
    };
  }, []);

  useLayoutEffect(() => {
    // Antes de todos: o Esc fecha só o menu (nem a pausa abre, nem o terminal atrás o recebe).
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    const onDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) closeRef.current();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, []);

  useEffect(() => {
    if (local !== undefined) box.current?.querySelector<HTMLElement>("input, button:not([disabled])")?.focus();
    if (view === "rename") box.current?.querySelector("input")?.select();
  }, [local, view]);

  const finish = (request: Promise<boolean>) =>
    void request.then(
      (ok) => (ok ? closeRef.current() : setFailed(true)),
      () => setFailed(true),
    );
  const name = AgentLabel.safeParse(draft.trim());
  const manageable = local?.canManage === true;
  const why = local === undefined || manageable ? (canRename ? null : t("agentMenu.oldServer")) : t(local === null ? "agentMenu.elsewhere" : "agentMenu.old");

  return createPortal(
    <div
      ref={box}
      class="agent-context"
      role="group"
      aria-label={t("agentMenu.menu", { name: target.label })}
      style={{ left: `${Math.max(8, Math.min(target.x + 6, innerWidth - WIDTH - 8))}px`, top: `${Math.max(8, Math.min(target.y, innerHeight - HEIGHT - 8))}px`, width: `${WIDTH}px` }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {view === "rename" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (name.success) finish(bridge.agents.rename(target.agentId, name.data));
          }}
        >
          <input type="text" aria-label={t("agentMenu.name")} maxLength={AGENT_LABEL_MAX} value={draft} onInput={(event) => setDraft(event.currentTarget.value)} />
          <button type="submit" disabled={!name.success}>
            {t("agentMenu.save")}
          </button>
        </form>
      ) : view === "confirm" ? (
        <>
          <p>{t("agentMenu.confirm")}</p>
          <button type="button" class="is-danger" onClick={() => finish(bridge.agents.stop(target.agentId))}>
            {t("agentMenu.stop")}
          </button>
          <button type="button" onClick={() => setView("items")}>
            {t("share.cancel")}
          </button>
        </>
      ) : (
        <>
          <p class="agent-context-name">{target.label}</p>
          <button type="button" disabled={!manageable || !canRename} onClick={() => setView("rename")}>
            {t("agentMenu.rename")}
          </button>
          <button type="button" class="is-danger" disabled={!manageable} onClick={() => setView("confirm")}>
            {t("agentMenu.stop")}
          </button>
          {why && <p>{why}</p>}
        </>
      )}
      {failed && <p role="alert">{t("agentMenu.gone")}</p>}
    </div>,
    document.body,
  );
}
