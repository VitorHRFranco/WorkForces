import type { AgentInfo, LocalPullRequest, PullRequest } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../src/i18n";
import { OfficeState } from "../src/office/office-state";
import { PrOrder, prTip, prsToSend } from "../src/office/pr";

const shown: PullRequest = { number: 12, url: "https://github.com/ana/loja/pull/12", ci: "running", draft: false };
const local: LocalPullRequest = { ...shown, title: "Vitrine nova", head: "a".repeat(40) };
const agent = (id: string, ownerId = 1, pr?: PullRequest | null): AgentInfo => ({ id, ownerId, ownerName: "ana", label: id, status: "idle", connected: true, ownerAway: false, ...(pr === undefined ? {} : { pr }) });

describe("a ordem entre a lista e o aviso (#120)", () => {
  it("uma lista pedida antes do aviso é velha só para aquele agente; a pedida depois vale", () => {
    const order = new PrOrder();
    const before = order.ask();
    expect(order.isOld("a", before)).toBe(false);
    order.tell("a");
    expect(order.isOld("a", before)).toBe(true);
    expect(order.isOld("b", before)).toBe(false);
    expect(order.isOld("a", order.ask())).toBe(false);
  });
});

describe("o PR em cima do robô (#120)", () => {
  beforeEach(() => setLang("pt-BR"));
  afterEach(() => setLang("pt-BR"));

  it("a dica diz o PR, o título e o CI; ao colega, sem o título", () => {
    expect(prTip(local)).toBe("PR #12: Vitrine nova\nCI rodando · clique para abrir");
    expect(prTip({ ...shown, ci: null, draft: true })).toBe("PR #12\nrascunho · sem CI · clique para abrir");
    expect(prTip({ ...local, title: "x".repeat(100) }).split("\n")[0]).toHaveLength("PR #12: ".length + 60);
    setLang("en");
    expect(prTip({ ...shown, ci: "failed" })).toBe("PR #12\nCI failed · click to open");
  });

  it("vale o que o seu app leu; sem ele, o que o dono mostra", () => {
    const state = new OfficeState();
    expect(state.prOf(agent("a"))).toBeNull();
    expect(state.prOf(agent("a", 2, shown))).toBe(shown);
    state.setPr("a", null);
    expect(state.prOf(agent("a", 1, shown))).toBeNull();
    state.setPr("a", local);
    expect(state.prOf(agent("a"))).toBe(local);
    state.setPr("a", undefined);
    expect(state.prOf(agent("a"))).toBeNull();
  });
});

describe("mostrar os PRs aos colegas (#120)", () => {
  const prs = new Map<string, LocalPullRequest | null>([["a", local], ["b", null]]);

  it("ligado: só os seus, só o que mudou, e sem título nem commit", () => {
    expect(prsToSend([agent("a"), agent("b"), agent("c", 2)], 1, prs, true)).toEqual([{ agentId: "a", pr: shown }]);
    expect(prsToSend([agent("a", 1, shown)], 1, prs, true)).toEqual([]);
    expect(prsToSend([agent("a", 1, { ...shown, ci: "passed" })], 1, prs, true)).toEqual([{ agentId: "a", pr: shown }]);
    expect(prsToSend([agent("b", 1, shown)], 1, prs, true)).toEqual([{ agentId: "b", pr: null }]);
  });

  it("ligado, um agente ainda não lido fica como está; desligado, tudo o que aparece sai", () => {
    expect(prsToSend([agent("novo", 1, shown)], 1, prs, true)).toEqual([]);
    expect(prsToSend([agent("novo", 1, shown), agent("a", 1, shown), agent("b"), agent("c", 2, shown)], 1, prs, false)).toEqual([{ agentId: "novo", pr: null }, { agentId: "a", pr: null }]);
  });
});
