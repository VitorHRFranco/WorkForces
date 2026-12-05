import type { MessageKey, SpawnError } from "@workforces/protocol";
import { t } from "../i18n";


/** O motivo da recusa, para quem pediu o agente. */
export function spawnErrorText(error: SpawnError): string {
  return t(`spawn.${error}` as MessageKey);
}
