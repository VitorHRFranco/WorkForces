import type { InviteCreated } from "@workforces/protocol";
import { useState } from "preact/hooks";
import { api, errorText } from "../api";
import { formatDate } from "../format";
import { CopyField } from "./copy-field";
import { Modal } from "./modal";
import { t } from "../i18n";

export function InviteModal({ onClose }: { onClose: () => void }) {
  const [invite, setInvite] = useState<InviteCreated | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setError(null);
    try {
      setInvite(await api.createInvite());
    } catch (failure) {
      setError(errorText(failure));
    }
  };

  return (
    <Modal title={t("invite.modal.title")} onClose={onClose}>
      <p class="muted">{t("invite.modal.intro")}</p>
      {invite ? (
        <>
          <CopyField value={invite.url} />
          {/* O link do app (com o pino) não abre no navegador: em chat que não o deixa clicável, ele é colado no app. */}
          {invite.url.startsWith("workforces://") && (
            <p class="muted">{t("invite.modal.paste")}</p>
          )}
          <p class="muted">{t("invite.modal.expires", { date: formatDate(invite.expiresAt) })}</p>
        </>
      ) : (
        <button type="button" class="wf-primary" onClick={create}>
          {t("invite.modal.create")}
        </button>
      )}
      {error && <p class="error" role="alert">{error}</p>}
    </Modal>
  );
}
