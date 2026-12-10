import { PostIt } from "../theme/postit";
import { t } from "../i18n";
import { Modal } from "./modal";

/** Confirmar antes de expulsar ou banir alguém (#71), com o nome da pessoa e o que acontece com ela. */
export function ConfirmAdminModal({ kind, name, onConfirm, onClose }: { kind: "kick" | "ban"; name: string; onConfirm(): void; onClose(): void }) {
  const yes = t(kind === "kick" ? "admin.kickYes" : "admin.banYes");
  return (
    <Modal title={t(kind === "kick" ? "admin.kickTitle" : "admin.banTitle", { name })} onClose={onClose}>
      <p class="claim-desk-body">{t(kind === "kick" ? "admin.kickBody" : "admin.banBody", { name })}</p>
      <div class="customize-actions">
        <PostIt paper="escuro-2" size="grande" class="cz-acao" label={t("common.cancel")} hint={null} onClick={onClose}>
          {t("common.cancel")}
        </PostIt>
        <PostIt paper="amarelo" size="grande" class="cz-acao" label={yes} hint={null} onClick={onConfirm}>
          {yes}
        </PostIt>
      </div>
    </Modal>
  );
}
