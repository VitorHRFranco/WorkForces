import type { HostStatus } from "@workforces/protocol";
import { t } from "../../i18n";

/** O estado do escritório deste computador, como a tela inicial mostra. */
export function hostStateText(status: HostStatus): string {
  switch (status.state) {
    case "starting":
      return t("host.state.starting");
    case "on":
      return t("host.state.on");
    case "stopping":
      return t("host.state.stopping");
    default:
      return t("host.state.off");
  }
}

/** O endereço do convite mudou desde a última vez que o escritório ligou; a tela inicial mostra. */
export function AddressChangedNotice({ status }: { status: HostStatus }) {
  if (!status.addressChanged) return null;
  return (
    <p class="notice" role="status">
      {t("host.addressChanged", { from: status.addressChanged.from, to: status.addressChanged.to })}
    </p>
  );
}
