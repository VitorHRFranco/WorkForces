import { CHAT_VISIBLE } from "@workforces/protocol";

/** De quanto em quanto tempo o app repete "ainda estou digitando"; o servidor esquece depois de 6 s (#57). */
export const TYPING_HEARTBEAT_MS = 3000;
/** Parado este tempo com texto no campo, a pessoa deixa de estar digitando (escreveu e foi embora com o foco no campo). */
export const TYPING_IDLE_MS = 5000;

/**
 * Decide quando avisar que a pessoa está digitando no chat (#57): campo com foco e algum caractere visível, mexido há menos
 * de 5 s. Avisa ao começar, repete a cada 3 s e avisa ao parar. Não sabe nada de rede: quem cria decide se manda.
 */
export class TypingSignal {
  private active = false;
  private focused = false;
  private draft = "";
  private lastEdit = 0;
  private lastSent = 0;

  constructor(private readonly send: (active: boolean) => void) {}

  /** O campo do chat mudou: foco, perda de foco, texto novo, enviado (rascunho vazio) ou fechado. */
  input(focused: boolean, draft: string, now: number): void {
    if (draft !== this.draft) this.lastEdit = now;
    this.focused = focused;
    this.draft = draft;
    this.update(now);
  }

  /** Chamado a cada segundo: repete o aviso enquanto dura, e para depois de 5 s parado. */
  tick(now: number): void {
    this.update(now);
    if (this.active && now - this.lastSent >= TYPING_HEARTBEAT_MS) this.emit(true, now);
  }

  private update(now: number): void {
    const typing = this.focused && CHAT_VISIBLE.test(this.draft) && now - this.lastEdit < TYPING_IDLE_MS;
    if (typing !== this.active) this.emit(typing, now);
  }

  private emit(active: boolean, now: number): void {
    this.active = active;
    this.lastSent = now;
    this.send(active);
  }
}
