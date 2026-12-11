/**
 * Quem pode digitar no agente, para o painel do dono (#73). A ponte é quem de fato escreve no PTY: se ela aceita alguém,
 * o dono vê e pode tirar, mesmo que o servidor (com bug ou hostil) diga que ninguém. Sem isso da ponte, vale o servidor.
 */
export function whoCanType(server: number | null | undefined, bridge: number | null | undefined): number | null {
  return bridge ?? server ?? null;
}
