import { describe, expect, it } from "vitest";
import { AgentInfo, ClientToServer, PullRequest, parsePrUrl } from "../src/index.js";

const url = "https://github.com/ana/loja.web/pull/12";
const pr = { number: 12, url, ci: "passed", draft: false };
const agentId = "0b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4b";

describe("o PR do agente (#120)", () => {
  it("só entende o link de um PR do GitHub", () => {
    expect(parsePrUrl(url)).toEqual({ repo: "ana/loja.web", number: 12 });
    const bad = ["http://github.com/a/b/pull/1", "https://github.com.mal.com/a/b/pull/1", "https://x@github.com/a/b/pull/1", `${url}/files`, `${url}?a=1`, `${url}\n`, "https://github.com/a/../pull/1", "https://github.com/a/b/pull/0", "https://github.com/--x/b c/pull/1", "javascript:alert(1)"];
    expect(bad.filter((link) => parsePrUrl(link) !== null)).toEqual([]);
  });

  it("recusa um número que não é o do link, e não deixa passar o título", () => {
    expect(PullRequest.safeParse({ ...pr, number: 13 }).success).toBe(false);
    expect(ClientToServer.parse({ type: "setAgentPr", agentId, pr: { ...pr, title: "segredo", head: "abc" } })).toEqual({ type: "setAgentPr", agentId, pr });
  });

  it("um PR que este app não entende não esconde o agente", () => {
    const agent = { id: agentId, ownerId: 1, ownerName: "ana", label: "loja", status: "idle", connected: true, ownerAway: false };
    expect(AgentInfo.parse({ ...agent, pr })).toEqual({ ...agent, pr });
    expect(AgentInfo.parse({ ...agent, pr: { ...pr, ci: "outro" } }).pr).toBeUndefined();
    expect(AgentInfo.parse(agent).pr).toBeUndefined();
  });
});
