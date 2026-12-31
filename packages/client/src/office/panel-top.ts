/** O que o topo do painel já gasta na largura: os recuos (20 + 16), o fechar (40) e um vão de 12 de cada lado do bloco. */
const HEAD_CHROME = 36 + 40 + 24;

/**
 * Se as abas cabem inteiras ao lado do bloco da direita (a cota e o "Permitir"). Não cabendo, elas descem para uma linha só
 * delas, com a largura toda, em vez de rolar num canto.
 */
export function tabsBeside({ tabs, head, aside }: { tabs: number; head: number; aside: number }): boolean {
  return aside > 0 && tabs + aside + HEAD_CHROME <= head;
}
