/** Quanto uma escolha espera a página começar a capturar. */
export const GRANT_MS = 10_000;

/** O que a pessoa escolheu mostrar (#118): uma fonte da lista (`display`: o monitor, se for um inteiro), ou "system" para o próprio sistema perguntar (Wayland). */
export type CaptureChoice = { id: string; name: string; display: string | null } | "system";

/** A licença de captura: nasce da escolha, vale uma vez e por pouco tempo. Sem ela, a página não captura nada. */
export class CaptureGrant {
  private choice: { what: CaptureChoice; sound: boolean; until: number; permitted: boolean } | null = null;

  constructor(private readonly now: () => number) {}

  /** `sound`: a pessoa marcou o som do computador. */
  arm(what: CaptureChoice, sound = false): void {
    this.choice = { what, sound, until: this.now() + GRANT_MS, permitted: false };
  }

  armed(): boolean {
    return this.choice !== null && this.now() < this.choice.until;
  }

  /** O Chromium pede a permissão antes de perguntar o que capturar: uma por escolha. */
  permit(): boolean {
    if (!this.armed() || this.choice!.permitted) return false;
    this.choice!.permitted = true;
    return true;
  }

  revoke(): void {
    this.choice = null;
  }

  take(): { what: CaptureChoice; sound: boolean } | null {
    const taken = this.armed() ? { what: this.choice!.what, sound: this.choice!.sound } : null;
    this.choice = null;
    return taken;
  }
}
