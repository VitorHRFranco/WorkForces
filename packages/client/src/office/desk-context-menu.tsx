import type { Point } from "@workforces/protocol";
import { createPortal } from "preact/compat";
import { useEffect, useRef } from "preact/hooks";
import { t } from "../i18n";
import type { DeskTarget } from "./map-menu";
import { useDismiss } from "./use-dismiss";

/** O espaço que o menu ocupa, para ele não sair da janela. */
const WIDTH = 280;
const HEIGHT = 220;

/** O menu do botão direito na mesa de alguém (#164), só para admins: expulsar e banir, com a pessoa no escritório ou não. */
export function DeskContextMenu({ desk, at, onPick, onClose }: { desk: DeskTarget; at: Point; onPick(kind: "kick" | "ban"): void; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, onClose);
  useEffect(() => box.current?.querySelector("button")?.focus(), []);
  const title = t("panel.deskOf", { owner: desk.name });
  const pick = (kind: "kick" | "ban") => {
    onClose();
    onPick(kind);
  };
  return createPortal(
    <div
      ref={box}
      class="agent-context"
      role="group"
      aria-label={title}
      style={{ left: `${Math.max(8, Math.min(at.x + 6, innerWidth - WIDTH - 8))}px`, top: `${Math.max(8, Math.min(at.y, innerHeight - HEIGHT - 8))}px`, width: `${WIDTH}px` }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <p class="agent-context-name">{title}</p>
      {desk.away && <p>{t("deskMenu.away")}</p>}
      <button type="button" aria-label={t("admin.kickName", { name: desk.name })} onClick={() => pick("kick")}>
        {t("admin.kickYes")}
        <span class="agent-context-note">{t("deskMenu.kickNote")}</span>
      </button>
      <button type="button" class="is-danger" aria-label={t("admin.banName", { name: desk.name })} onClick={() => pick("ban")}>
        {t("admin.banYes")}
        <span class="agent-context-note">{t("deskMenu.banNote")}</span>
      </button>
    </div>,
    document.body,
  );
}
