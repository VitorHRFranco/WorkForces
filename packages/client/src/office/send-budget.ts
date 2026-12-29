export type SendKind = "move" | "chat" | "watch" | "input" | "mouse" | "board" | "cursor";

/**
 * Mensagens por segundo do lado do navegador, abaixo dos limites do servidor (move 20, chat 5, watch 20, board 30).
 * `input` (#73) já chega juntado pela `RemoteInput`, `mouse` (#170, servidor 25) pela `RemoteMouse` e `board` (#119) pela fila de 20/s do `BoardState`; `cursor`, o ponteiro no quadro,
 * sai no máximo 10 vezes por segundo pela `BoardCursors`.
 */
export const SEND_LIMITS: Record<SendKind, number> = { move: 12, chat: 4, watch: 10, input: 25, mouse: 22, board: 25, cursor: 11 };

/** Janela deslizante de 1 s por tipo: o que passar do limite é descartado aqui, antes de o servidor fechar com 4008. */
export class SendBudget {
  private readonly sent: Record<SendKind, number[]> = { move: [], chat: [], watch: [], input: [], mouse: [], board: [], cursor: [] };

  allow(kind: SendKind, now: number): boolean {
    const recent = this.sent[kind].filter((time) => now - time < 1_000);
    const ok = recent.length < SEND_LIMITS[kind];
    if (ok) recent.push(now);
    this.sent[kind] = recent;
    return ok;
  }

  /** Quando cabe a próxima mensagem desse tipo: agora, ou quando a mais antiga da janela sair dela. */
  nextAllowedAt(kind: SendKind, now: number): number {
    const recent = this.sent[kind].filter((time) => now - time < 1_000);
    return recent.length < SEND_LIMITS[kind] ? now : recent[0]! + 1_000;
  }
}
