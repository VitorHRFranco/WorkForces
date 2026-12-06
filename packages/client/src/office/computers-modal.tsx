import type { TokenInfo } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { api, errorText } from "../api";
import { formatDate } from "../format";
import { Modal } from "./modal";
import { localize, t } from "../i18n";

export function ComputersModal({ onClose }: { onClose: () => void }) {
  const [tokens, setTokens] = useState<TokenInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reload = () => api.listTokens().then(setTokens, (failure: unknown) => setError(errorText(failure)));

  useEffect(() => {
    void reload();
  }, []);

  const revoke = async (token: TokenInfo) => {
    if (!confirm(t("computers.confirm", { name: token.name }))) return;
    setError(null);
    try {
      await api.revokeToken(token.id);
      await reload();
    } catch (failure) {
      setError(errorText(failure));
    }
  };

  return (
    <Modal title={t("computers.title")} onClose={onClose}>
      <p class="muted">
        {t("computers.intro")}
      </p>
      {error && (
        <p class="error" role="alert">
          {localize(error)}
        </p>
      )}
      <ul class="tokens">
        {tokens.map((token) => (
          <li key={token.id}>
            <span>{token.name}</span>
            <button type="button" onClick={() => revoke(token)}>
              {t("computers.revoke")}
            </button>
            <span class="muted">
              {t("computers.created", { date: formatDate(token.createdAt) })} · {token.lastUsedAt ? t("computers.used", { date: formatDate(token.lastUsedAt) }) : t("computers.neverUsed")}
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
