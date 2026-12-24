/** Quanto uma escolha espera a página começar a capturar. */
export const GRANT_MS = 10_000;

/** O que a pessoa escolheu mostrar (#118): uma fonte da lista, ou "system" para o próprio sistema perguntar (Wayland). */
export type CaptureChoice = { id: string; name: string } | "system";

/** A licença de captura: nasce da escolha, vale uma vez e por pouco tempo. Sem ela, a página não captura nada. */
export class CaptureGrant {
  private choice: { what: CaptureChoice; until: number } | null = null;

  constructor(private readonly now: () => number) {}

  arm(what: CaptureChoice): void {
    this.choice = { what, until: this.now() + GRANT_MS };
  }

  armed(): boolean {
    return this.choice !== null && this.now() < this.choice.until;
  }

  take(): CaptureChoice | null {
    const what = this.armed() ? this.choice!.what : null;
    this.choice = null;
    return what;
  }
}
