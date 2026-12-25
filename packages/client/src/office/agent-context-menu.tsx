import { AGENT_LABEL_MAX, AgentLabel, parsePrUrl, type LocalAgentInfo, type LocalPullRequest, type PrActionResult, type PullRequest } from "@workforces/protocol";
import { createPortal } from "preact/compat";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { t } from "../i18n";

/** De qual agente é o menu, e onde o botão direito foi clicado (coordenadas da página). */
export interface AgentMenuTarget {
  agentId: string;
  label: string;
  /** O agente é seu? Num de colega, o menu só tem o PR (#120). */
  mine: boolean;
  /** O PR em cima do robô ao abrir o menu (#120). */
  pr: PullRequest | LocalPullRequest | null;
  x: number;
  y: number;
}

/** O espaço que o menu ocupa, para ele não sair da janela. */
const WIDTH = 250;
const HEIGHT = 150;
/** Com o PR, os itens dele e a pergunta antes de juntar. */
const PR_HEIGHT = 270;

/**
 * O menu do botão direito num agente seu (#83): renomear e excluir. Só mexe num agente aberto neste computador; nos outros
 * casos os itens ficam apagados, com o motivo. Com um PR aberto (#120), também abre e junta o PR; no agente de um colega,
 * abre e aprova.
 */
export function AgentContextMenu({ target, canRename, onDone, onClose }: { target: AgentMenuTarget; /** O servidor entende o nome novo. */ canRename: boolean; /** O PR foi juntado ou aprovado (#120). */ onDone: (text: string) => void; onClose: () => void }) {
  /** undefined: ainda perguntando ao app. null: não está neste computador. */
  const [local, setLocal] = useState<LocalAgentInfo | null | undefined>(undefined);
  const [view, setView] = useState<"items" | "rename" | "confirm" | "pr">("items");
  const [draft, setDraft] = useState(target.label);
  const [failed, setFailed] = useState(false);
  /** Por que o GitHub não juntou ou aprovou (#120), e o que ele respondeu. */
  const [refused, setRefused] = useState<Extract<PrActionResult, { ok: false }> | null>(null);
  const [asking, setAsking] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    let active = true;
    if (!target.mine) return setLocal(null);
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
    // Antes de juntar ou aprovar (#120), o foco fica no "Cancelar": um Enter a mais não mexe no GitHub.
    if (local !== undefined) box.current?.querySelector<HTMLElement>(view === "pr" ? "button:last-of-type" : "input, button:not([disabled])")?.focus();
    if (view === "rename") box.current?.querySelector("input")?.select();
  }, [local, view]);

  const finish = (request: Promise<boolean>) =>
    void request.then(
      (ok) => (ok ? closeRef.current() : setFailed(true)),
      () => setFailed(true),
    );
  const { pr, mine } = target;
  const act = (request: Promise<PrActionResult>) => {
    setAsking(true);
    setRefused(null);
    void request
      .catch((): PrActionResult => ({ ok: false, reason: "failed" }))
      .then((result) => {
        setAsking(false);
        if (!result.ok) return setRefused(result);
        onDone(t(`pr.${result.outcome}`, { number: pr!.number }));
        closeRef.current();
      });
  };
  // Juntar é só do dono, pelo app em que o agente está: é ele que sabe o commit que a pessoa viu.
  const canMerge = mine && !!local && pr !== null && "head" in pr;
  const name = AgentLabel.safeParse(draft.trim());
  const manageable = local?.canManage === true;
  const why = local === undefined || manageable ? (canRename ? null : t("agentMenu.oldServer")) : t(local === null ? "agentMenu.elsewhere" : "agentMenu.old");

  return createPortal(
    <div
      ref={box}
      class="agent-context"
      role="group"
      aria-label={t("agentMenu.menu", { name: target.label })}
      style={{ left: `${Math.max(8, Math.min(target.x + 6, innerWidth - WIDTH - 8))}px`, top: `${Math.max(8, Math.min(target.y, innerHeight - (pr ? PR_HEIGHT : HEIGHT) - 8))}px`, width: `${WIDTH}px` }}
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
      ) : view === "pr" && pr ? (
        <>
          <p>{t(mine ? "pr.mergeConfirm" : "pr.approveConfirm", { number: pr.number, repo: parsePrUrl(pr.url)?.repo ?? "" })}</p>
          {pr.ci !== "passed" && <p class="is-warning">{t(pr.ci === "running" ? "pr.warnRunning" : pr.ci === "failed" ? "pr.warnFailed" : "pr.warnNoCi")}</p>}
          <button
            type="button"
            disabled={asking}
            onClick={(event) => {
              // O segundo clique de um clique duplo no item do menu cairia aqui.
              if (event.detail > 1) return;
              act(mine && "head" in pr ? bridge.agents.mergePr(target.agentId, { url: pr.url, head: pr.head }) : bridge.agents.approvePr(pr.url));
            }}
          >
            {t(mine ? "pr.mergeNow" : "pr.approveNow")}
          </button>
          <button type="button" disabled={asking} onClick={() => setView("items")}>
            {t("share.cancel")}
          </button>
          {asking && <p role="status">{t("pr.doing")}</p>}
          {refused && (
            <p role="alert">
              {t(refused.reason === "noGh" ? "pr.noGh" : refused.reason === "changed" ? "pr.changed" : "pr.refused")}
              {refused.detail && <span class="agent-context-detail">{refused.detail}</span>}
            </p>
          )}
        </>
      ) : (
        <>
          <p class="agent-context-name">{target.label}</p>
          {pr && (
            <button
              type="button"
              onClick={() => {
                window.open(pr.url);
                onClose();
              }}
            >
              {t("pr.open", { number: pr.number })}
            </button>
          )}
          {pr && (canMerge || !mine) && (
            <button type="button" disabled={mine && pr.draft} onClick={() => setView("pr")}>
              {t(mine ? "pr.merge" : "pr.approve", { number: pr.number })}
            </button>
          )}
          {pr?.draft && canMerge && <p>{t("pr.draftNoMerge")}</p>}
          {mine && (
            <>
              <button type="button" disabled={!manageable || !canRename} onClick={() => setView("rename")}>
                {t("agentMenu.rename")}
              </button>
              <button type="button" class="is-danger" disabled={!manageable} onClick={() => setView("confirm")}>
                {t("agentMenu.stop")}
              </button>
              {why && <p>{why}</p>}
            </>
          )}
        </>
      )}
      {failed && <p role="alert">{t("agentMenu.gone")}</p>}
    </div>,
    document.body,
  );
}
