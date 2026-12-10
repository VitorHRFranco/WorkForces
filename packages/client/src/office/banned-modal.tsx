import type { BannedUser } from "@workforces/protocol";
import { t } from "../i18n";
import { Modal } from "./modal";

/** As contas banidas do escritório (#71), com "Desbanir": o escritório hospedado não tem console. */
export function BannedModal({ users, onUnban, onClose }: { users: BannedUser[] | null; onUnban(user: BannedUser): void; onClose(): void }) {
  return (
    <Modal title={t("admin.bannedTitle")} onClose={onClose}>
      {users === null ? (
        <p class="banned-empty">{t("common.loading")}</p>
      ) : users.length === 0 ? (
        <p class="banned-empty">{t("admin.bannedNone")}</p>
      ) : (
        <ul class="banned-list">
          {users.map((user) => (
            <li key={user.id}>
              <span class="banned-name">{user.name}</span>
              <button type="button" onClick={() => onUnban(user)} aria-label={t("admin.unbanName", { name: user.name })}>
                {t("admin.unban")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
