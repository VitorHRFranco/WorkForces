import type { CurrentOffice } from "@workforces/protocol";

/**
 * Com que nome entrar (#49): a conta lembrada daquele escritório (com a sessão vencida depois de trocar o nome, a conta ainda
 * tem o nome antigo; ao entrar, o app leva o novo); sem conta lembrada, o nome do perfil; sem nenhum, null.
 */
export function loginName(office: CurrentOffice, profileName: string | null): string | null {
  return office.userName ?? profileName;
}
