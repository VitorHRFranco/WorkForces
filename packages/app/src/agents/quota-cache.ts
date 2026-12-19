import { liveQuota, type AiId, type AiQuota, type QuotaAnswer } from "@workforces/protocol";

/** Codex e Antigravity abrem um programa para dizer a cota (#92): uma leitura vale por este tempo… */
export const QUOTA_FRESH_MS = 5 * 60_000;
/** …e uma sem cota, ou com uma janela que já renovou, por este. */
export const QUOTA_RETRY_MS = 60_000;

const countWindows = (quota: AiQuota | null): number => quota?.groups.reduce((sum, group) => sum + group.windows.length, 0) ?? 0;

interface Saved {
  quota: AiQuota | null;
  readAt: number;
}

/** A cota de cada IA deste computador (#92), só na memória. É da conta, e não do agente: vale para todos os agentes da IA. */
export class QuotaCache {
  private readonly saved = new Map<AiId, Saved>();
  private readonly reading = new Map<AiId, Promise<void>>();

  constructor(private readonly now: () => number = Date.now) {}

  /** `ask` pergunta aos agentes da IA; null: nenhum respondeu, o que não diz nada sobre a conta e não é guardado. */
  async read(ai: AiId, ask: () => Promise<QuotaAnswer | null>): Promise<QuotaAnswer> {
    // O Claude conta a cota a cada sessão, sem abrir nada: pergunta sempre, e vale a mais nova que algum agente contou.
    if (ai === "claude") {
      const answer = await ask();
      const saved = this.saved.get(ai)?.quota ?? null;
      if (answer?.quota && (saved === null || answer.quota.readAt > saved.readAt)) this.saved.set(ai, { quota: answer.quota, readAt: this.now() });
      const quota = this.live(ai);
      return { quota, pending: quota === null && answer?.pending === true };
    }
    const saved = this.saved.get(ai);
    const keep = saved?.quota && countWindows(this.live(ai)) === countWindows(saved.quota) ? QUOTA_FRESH_MS : QUOTA_RETRY_MS;
    if (!saved || this.now() - saved.readAt >= keep) {
      let reading = this.reading.get(ai);
      if (!reading) {
        reading = ask()
          .then((answer) => void (answer && this.saved.set(ai, { quota: answer.quota, readAt: this.now() })))
          .finally(() => this.reading.delete(ai));
        this.reading.set(ai, reading);
      }
      await reading;
    }
    return { quota: this.live(ai), pending: false };
  }

  private live(ai: AiId): AiQuota | null {
    const quota = this.saved.get(ai)?.quota ?? null;
    return quota && liveQuota(quota, this.now());
  }
}
