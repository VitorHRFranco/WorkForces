import type { LocalPullRequest } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrRead } from "../src/agents/gh.js";
import { PR_WAITS, PrWatch } from "../src/agents/pr-watch.js";

const pr = (ci: LocalPullRequest["ci"], number = 12): LocalPullRequest => ({ number, url: `https://github.com/ana/loja/pull/${number}`, title: "Vitrine", head: "a".repeat(40), draft: false, ci });

describe("acompanhar o PR (#120)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(first: PrRead) {
    const now = { read: first };
    const read = vi.fn(async (_folder: string) => now.read);
    const changes: [string[], LocalPullRequest | null][] = [];
    const watch = new PrWatch(read, (ids, value) => changes.push([ids, value]));
    return { now, read, changes, watch };
  }
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it("agentes na mesma pasta dividem a leitura", async () => {
    const { read, changes, watch } = setup(pr("running"));
    watch.add("a", "/loja");
    watch.add("b", "/loja");
    expect(watch.of("a")).toBeUndefined();
    await pass(0);
    expect(read).toHaveBeenCalledTimes(1);
    expect(changes).toEqual([[["a", "b"], pr("running")]]);
    expect(watch.of("b")).toEqual(pr("running"));
  });

  it("olha mais vezes com o CI rodando, e menos sem PR; sem mudança, não avisa", async () => {
    const { now, read, changes, watch } = setup("none");
    watch.add("a", "/loja");
    await pass(0);
    await pass(PR_WAITS.none - 1);
    expect(read).toHaveBeenCalledTimes(1);
    now.read = pr("running");
    await pass(1);
    await pass(PR_WAITS.soon * 2);
    expect(read).toHaveBeenCalledTimes(4);
    now.read = pr("passed");
    await pass(PR_WAITS.soon);
    // Acabou de mudar: mais uma olhada logo, e daí em diante devagar.
    await pass(PR_WAITS.soon);
    expect(read).toHaveBeenCalledTimes(6);
    await pass(PR_WAITS.open - 1);
    expect(read).toHaveBeenCalledTimes(6);
    expect(changes.map(([, value]) => value?.ci ?? null)).toEqual([null, "running", "passed"]);
  });

  it("o agente terminou: olha agora, mas nunca uma leitura colada na outra", async () => {
    const { now, read, changes, watch } = setup("none");
    watch.add("a", "/loja");
    await pass(0);
    now.read = pr(null);
    watch.refresh("a");
    watch.refresh("a");
    await pass(1_000);
    expect(read).toHaveBeenCalledTimes(1);
    await pass(4_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(changes.at(-1)?.[1]?.number).toBe(12);
  });

  it("uma falha solta não apaga a plaquinha; três seguidas apagam", async () => {
    const { now, watch } = setup(pr("passed"));
    watch.add("a", "/loja");
    await pass(0);
    now.read = "error";
    await pass(PR_WAITS.soon);
    await pass(PR_WAITS.open);
    expect(watch.of("a")).toEqual(pr("passed"));
    await pass(PR_WAITS.open);
    expect(watch.of("a")).toBeNull();
  });

  it("sem agente na pasta, para de olhar, também com uma leitura no meio", async () => {
    const { read, changes, watch } = setup(pr("running"));
    watch.add("a", "/loja");
    const reading = pass(0);
    watch.remove("a");
    await reading;
    await pass(PR_WAITS.none * 2);
    expect(read.mock.calls.length).toBeLessThanOrEqual(1);
    expect(changes).toEqual([]);
    expect(watch.of("a")).toBeUndefined();
  });
});
