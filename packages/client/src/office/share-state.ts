/**
 * Quem pode digitar no agente, para o painel do dono (#73). A ponte é quem de fato escreve no PTY: se ela aceita alguém,
 * o dono vê e pode tirar, mesmo que o servidor (com bug ou hostil) diga que ninguém. Sem isso da ponte, vale o servidor.
 */
export function whoCanType(server: number | null | undefined, bridge: number | null | undefined): number | null {
  return bridge ?? server ?? null;
}

/**
 * As pessoas da fileira "Permitir uso de IA" de um agente: quem assiste agora (na mesa do dono), menos o próprio dono, e
 * quem pode usar, mesmo que já não esteja assistindo (o dono precisa ver para tirar). Uma pessoa por vez fica liberada.
 */
export function allowRow(watchers: readonly number[], allowed: number | null, myId: number): { id: number; allowed: boolean }[] {
  const ids = watchers.filter((id) => id !== myId);
  if (allowed !== null && !ids.includes(allowed)) ids.push(allowed);
  return ids.map((id) => ({ id, allowed: id === allowed }));
}

/** Quem fica liberado depois de clicar numa pessoa: ela, se estava vermelha; ninguém, se era ela a verde. */
export function nextAllowed(clicked: number, allowed: number | null): number | null {
  return clicked === allowed ? null : clicked;
}
