import { USER_NAME_PATTERN } from "@workforces/protocol";
import type { StoredOffice } from "./offices/store.js";

/**
 * O nome do perfil para quem atualizou o app já tendo contas (antes, o nome era o de cada conta): o do último escritório
 * usado, se for válido; senão o primeiro válido dos outros; sem nenhum, null (o Personalizar pede).
 */
export function initialProfileName(offices: readonly StoredOffice[], lastUsedId: string | null): string | null {
  const valid = (name: string | null): name is string => name !== null && USER_NAME_PATTERN.test(name);
  const last = offices.find((office) => office.id === lastUsedId)?.userName ?? null;
  if (valid(last)) return last;
  return offices.map((office) => office.userName).find(valid) ?? null;
}
