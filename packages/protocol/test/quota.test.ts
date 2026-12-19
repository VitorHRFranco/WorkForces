import { describe, expect, it } from "vitest";
import { AgentToApp, AiQuota, AppToAgent, LocalInfo, liveQuota } from "../src/index.js";

const NOW = 1_800_000_000_000;
const window = (left: number, resetsAt: number | null, minutes = 300) => ({ minutes, left, resetsAt });

describe("cota da IA (#92)", () => {
  it("liveQuota tira a janela que já renovou e mantém a que não diz quando renova", () => {
    const quota: AiQuota = { readAt: NOW, groups: [{ name: null, windows: [window(10, NOW - 1), window(20, NOW + 1, 10_080), window(30, null, 60)] }] };
    expect(liveQuota(quota, NOW)!.groups[0]!.windows.map((w) => w.left)).toEqual([20, 30]);
  });

  it("liveQuota dá null quando não sobra janela nenhuma", () => {
    expect(liveQuota({ readAt: NOW, groups: [{ name: null, windows: [window(10, NOW)] }] }, NOW)).toBeNull();
  });

  it("o que resta fica entre 0 e 100", () => {
    const of = (left: number) => AiQuota.safeParse({ readAt: NOW, groups: [{ name: null, windows: [window(left, null)] }] }).success;
    expect([of(-1), of(0), of(100), of(101)]).toEqual([false, true, true, false]);
  });

  it("o pedido e a resposta passam pelo canal local; o info de uma ponte antiga continua valendo", () => {
    expect(AppToAgent.safeParse({ type: "readQuota" }).success).toBe(true);
    expect(AgentToApp.safeParse({ type: "quota", quota: null, pending: true }).success).toBe(true);
    const old = { type: "info", agentId: "3f0c8f7e-5d0a-4c57-9a58-0f1d3c6b7a11", label: null, office: null, cols: 80, rows: 24, state: "idle" };
    expect(LocalInfo.parse(old).canQuota).toBeUndefined();
  });
});
