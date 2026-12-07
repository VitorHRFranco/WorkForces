import type { CurrentOffice } from "@workforces/protocol";

/**
 * Com que nome entrar (#49): a conta lembrada daquele escritório (com a sessão vencida depois de trocar o nome, a conta ainda
 * tem o nome antigo; ao entrar, o app leva o novo); sem conta lembrada, o nome do perfil; sem nenhum, null.
 */
export function loginName(office: CurrentOffice, profileName: string | null): string | null {
  return office.userName ?? profileName;
}

/**
 * Os nomes a tentar, em ordem: o de `loginName` e, se ele for recusado, o do perfil. A conta lembrada aqui pode ter sido
 * renomeada noutro computador (ou a confirmação da troca não chegou): sem campo de nome, o do perfil é a saída.
 */
export function loginNames(office: CurrentOffice, profileName: string | null): string[] {
  return [...new Set([office.userName, profileName].filter((name): name is string => name !== null))];
}
