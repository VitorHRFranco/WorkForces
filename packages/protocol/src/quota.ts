import { z } from "zod";

/**
 * A cota de uma IA (#92): quanto resta em cada janela e quando ela renova. É da conta da pessoa: só passa entre a ponte e
 * o app no computador dela, nunca pelo escritório.
 */
export const QuotaWindow = z.object({
  /** A duração da janela, como a IA informa: 300 (5 horas), 10080 (uma semana), 43200 (30 dias)… */
  minutes: z.number().int().min(1).max(1_000_000),
  /** Quanto resta, de 0 a 100. */
  left: z.number().min(0).max(100),
  /** Quando renova (ms desde 1970); null quando a IA não diz. */
  resetsAt: z.number().int().min(0).nullable(),
});
export type QuotaWindow = z.infer<typeof QuotaWindow>;

/** Janelas que valem juntas. O Antigravity tem dois grupos, um por família de modelos; nas outras IAs, um só, sem nome. */
export const QuotaGroup = z.object({ name: z.enum(["gemini", "third-party"]).nullable(), windows: z.array(QuotaWindow).min(1).max(4) });
export type QuotaGroup = z.infer<typeof QuotaGroup>;

export const AiQuota = z.object({ groups: z.array(QuotaGroup).min(1).max(4), readAt: z.number().int().min(0) });
export type AiQuota = z.infer<typeof AiQuota>;

/** A resposta a um pedido de cota. `pending`: o Claude só a informa depois da primeira resposta da sessão. */
export interface QuotaAnswer {
  quota: AiQuota | null;
  pending: boolean;
}

/** Sem as janelas que já renovaram (o número delas é velho); null se não sobrar nenhuma. */
export function liveQuota(quota: AiQuota, now: number): AiQuota | null {
  const groups = quota.groups
    .map((group) => ({ ...group, windows: group.windows.filter((window) => window.resetsAt === null || window.resetsAt > now) }))
    .filter((group) => group.windows.length > 0);
  return groups.length === 0 ? null : { ...quota, groups };
}
