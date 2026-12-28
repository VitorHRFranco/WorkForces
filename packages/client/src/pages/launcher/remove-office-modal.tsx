import { t } from "../../i18n";
import { Modal } from "../../office/modal";
import { PostIt } from "../../theme/postit";

/** Confirmar antes de apagar o escritório deste computador (#164), com o que se perde: não dá para desfazer. */
export function RemoveOfficeModal({ onConfirm, onClose }: { onConfirm(): void; onClose(): void }) {
  return (
    <Modal title={t("host.removeTitle")} onClose={onClose}>
      <p class="claim-desk-body">{t("host.removeBody")}</p>
      <div class="customize-actions">
        <PostIt paper="escuro-2" size="grande" class="cz-acao" label={t("common.cancel")} hint={null} onClick={onClose}>
          {t("common.cancel")}
        </PostIt>
        <PostIt paper="vermelho" size="grande" class="cz-acao" label={t("host.removeYes")} hint={null} onClick={onConfirm}>
          {t("host.removeYes")}
        </PostIt>
      </div>
    </Modal>
  );
}
