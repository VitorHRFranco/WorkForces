import type { AiQuota, QuotaAnswer } from "@workforces/protocol";
import { beforeEach, describe, expect, it } from "vitest";
import { QUOTA_FRESH_MS, QUOTA_RETRY_MS, QuotaCache } from "../src/agents/quota-cache.js";

describe("QuotaCache (#92)", () => {
  let now: number;
  let asks: number;
  let cache: QuotaCache;
  beforeEach(() => {
    now = 1_800_000_000_000;
    asks = 0;
    cache = new QuotaCache(() => now);
  });
  const quota = (left: number, readAt = now, resetsAt: number | null = null): AiQuota => ({ readAt, groups: [{ name: null, windows: [{ minutes: 300, left, resetsAt }] }] });
  const answering = (answer: QuotaAnswer | null) => async () => {
    asks++;
    return answer;
  };
  const left = (answer: QuotaAnswer) => answer.quota?.groups[0]!.windows[0]!.left ?? null;

  it("cinco pedidos juntos fazem uma leitura, e outra só depois de 5 minutos", async () => {
    const ask = answering({ quota: quota(40), pending: false });
    expect((await Promise.all(Array.from({ length: 5 }, () => cache.read("codex", ask)))).map(left)).toEqual([40, 40, 40, 40, 40]);
    now += QUOTA_FRESH_MS - 1;
    await cache.read("codex", ask);
    expect(asks).toBe(1);
    now += 1;
    await cache.read("codex", ask);
    expect(asks).toBe(2);
  });

  it("sem cota, lê de novo depois de um minuto; um agente que não respondeu não conta", async () => {
    await cache.read("codex", answering(null));
    expect(left(await cache.read("codex", answering({ quota: quota(20), pending: false })))).toBe(20);
    expect(await cache.read("gemini", answering({ quota: null, pending: false }))).toEqual({ quota: null, pending: false });
    expect(left(await cache.read("gemini", answering({ quota: quota(10), pending: false })))).toBeNull();
    now += QUOTA_RETRY_MS;
    expect(left(await cache.read("gemini", answering({ quota: quota(10), pending: false })))).toBe(10);
  });

  it("uma janela que renovou some, mesmo com a leitura ainda valendo", async () => {
    await cache.read("codex", answering({ quota: quota(5, now, now + 1000), pending: false }));
    now += 1000;
    expect(left(await cache.read("codex", answering(null)))).toBeNull();
    // E a leitura seguinte não espera os 5 minutos.
    now += QUOTA_RETRY_MS;
    expect(left(await cache.read("codex", answering({ quota: quota(100), pending: false })))).toBe(100);
  });

  it("Claude: pergunta sempre, e a sessão nova mostra o que outra já contou", async () => {
    expect(await cache.read("claude", answering({ quota: null, pending: true }))).toEqual({ quota: null, pending: true });
    expect(left(await cache.read("claude", answering({ quota: quota(70), pending: false })))).toBe(70);
    expect(await cache.read("claude", answering({ quota: null, pending: true }))).toMatchObject({ pending: false, quota: { readAt: now } });
    // Um agente parado há mais tempo não troca o número pelo velho dele.
    expect(left(await cache.read("claude", answering({ quota: quota(90, now - 1), pending: false })))).toBe(70);
    expect(asks).toBe(4);
  });
});
