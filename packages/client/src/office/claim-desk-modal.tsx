import { PostIt } from "../theme/postit";
import { t } from "../i18n";
import { Modal } from "./modal";

/** Confirmar antes de trocar de mesa (#63): a mesa clicada estava livre; os agentes vão junto, porque seguem o dono. */
export function ClaimDeskModal({ onConfirm, onClose }: { onConfirm(): void; onClose(): void }) {
  return (
    <Modal title={t("desk.claimTitle")} onClose={onClose}>
      <p class="claim-desk-body">{t("desk.claimBody")}</p>
      <div class="customize-actions">
        <PostIt paper="escuro-2" size="grande" class="cz-acao" label={t("common.cancel")} hint={null} onClick={onClose}>
          {t("common.cancel")}
        </PostIt>
        <PostIt paper="amarelo" size="grande" class="cz-acao" label={t("desk.claimYes")} hint={null} onClick={onConfirm}>
          {t("desk.claimYes")}
        </PostIt>
      </div>
    </Modal>
  );
}
