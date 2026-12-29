export type SendKind = "move" | "chat" | "watch" | "input" | "mouse" | "board" | "cursor";

/**
 * Mensagens por segundo do lado do navegador, abaixo dos limites do servidor (move 20, chat 5, watch 20, board 30).
 * `input` (#73) já chega juntado pela `RemoteInput`, `mouse` (#170, servidor 25) pela `RemoteMouse` e `board` (#119) pela fila de 20/s do `BoardState`; `cursor`, o ponteiro no quadro,
 * sai no máximo 10 vezes por segundo pela `BoardCursors`.
 */
export const SEND_LIMITS: Record<SendKind, number> = { move: 12, chat: 4, watch: 10, input: 25, mouse: 22, board: 25, cursor: 11 };

/**
 * A digitação e o mouse do colega juntos (#170): uma tecla segurada com a roda girando chegaria perto das 50 mensagens por
 * segundo com que o servidor fecha a conexão, e uma parada curta da rede as entrega todas de uma vez. Quem cede é o mouse.
 */
const INPUT_AND_MOUSE = 35;

/** Janela deslizante de 1 s por tipo: o que passar do limite é descartado aqui, antes de o servidor fechar com 4008. */
export class SendBudget {
  private readonly sent: Record<SendKind, number[]> = { move: [], chat: [], watch: [], input: [], mouse: [], board: [], cursor: [] };

  allow(kind: SendKind, now: number): boolean {
    const recent = this.sent[kind].filter((time) => now - time < 1_000);
    const typed = kind === "mouse" ? this.sent.input.filter((time) => now - time < 1_000).length : 0;
    const ok = recent.length < Math.min(SEND_LIMITS[kind], kind === "mouse" ? INPUT_AND_MOUSE - typed : Number.POSITIVE_INFINITY);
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
