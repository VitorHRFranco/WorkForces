import type { CiEnd, LocalPullRequest } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrRead, ReadPullRequest } from "../src/agents/gh.js";
import { PR_WAITS, PrWatch } from "../src/agents/pr-watch.js";

const pr = (ci: LocalPullRequest["ci"], number = 12, more: Partial<ReadPullRequest> = {}): ReadPullRequest => ({
  number,
  url: `https://github.com/ana/loja/pull/${number}`,
  title: "Vitrine",
  head: "a".repeat(40),
  draft: false,
  ci,
  end: ci === "running" ? null : ci,
  ...more,
});

describe("acompanhar o PR (#120)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(first: PrRead) {
    const now = { read: first };
    const read = vi.fn(async (_folder: string) => now.read);
    const changes: [string[], LocalPullRequest | null][] = [];
    const ends: [string[], number, CiEnd][] = [];
    const watch = new PrWatch(read, (ids, value) => changes.push([ids, value]), (ids, { number }, end) => ends.push([ids, number, end]));
    return { now, read, changes, ends, watch };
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
    // Acabou: mais uma olhada logo, para confirmar, e daí em diante devagar.
    await pass(PR_WAITS.confirm);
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

  /** Uma leitura por item, com os agentes "a" e "b" na pasta, e o que foi avisado. */
  async function endsOf(...reads: PrRead[]) {
    const { now, ends, watch } = setup(reads[0]!);
    watch.add("a", "/loja");
    watch.add("b", "/loja");
    await pass(0);
    for (const next of reads.slice(1)) {
      now.read = next;
      watch.refresh("a");
      await pass(5_000);
    }
    return ends;
  }
  const NEXT = { head: "b".repeat(40) };

  it("o fim do CI é avisado uma vez só, com tudo terminado em duas leituras seguidas", async () => {
    expect(await endsOf(pr("running"), pr("passed"), pr("passed"), pr("passed"))).toEqual([[["a", "b"], 12, "passed"]]);
    // Uma falha com o resto rodando ainda não é o fim.
    expect(await endsOf(pr("running"), pr("failed", 12, { end: null }), pr("failed", 12, { end: null }))).toEqual([]);
    expect(await endsOf(pr("failed", 12, { end: null }), pr("failed"), pr("failed"))).toEqual([[["a", "b"], 12, "failed"]]);
    // Entre um teste e o que depende dele, nada roda por uns segundos.
    expect(await endsOf(pr("running"), pr("passed"), pr("running"), pr("failed"), pr("failed"))).toEqual([[["a", "b"], 12, "failed"]]);
    // Sem rede não confirma nada.
    expect(await endsOf(pr("running"), pr("passed"), "error")).toEqual([]);
    expect(await endsOf(pr("running"), pr("passed"), "error", pr("passed"))).toHaveLength(1);
  });

  it("cada CI novo avisa de novo: o do commit seguinte, mesmo sem o ver rodando, e o que foi refeito", async () => {
    expect(await endsOf(pr("passed"), pr("failed", 12, NEXT), pr("failed", 12, NEXT))).toEqual([[["a", "b"], 12, "failed"]]);
    expect(await endsOf(pr("running"), pr("failed"), pr("failed"), pr("running"), pr("passed"), pr("passed"))).toHaveLength(2);
  });

  it("um CI que já tinha terminado, um PR sem CI e um PR fechado não avisam", async () => {
    expect(await endsOf(pr("passed"), pr("passed"), pr("passed"))).toEqual([]);
    expect(await endsOf(pr("running", 12), pr("passed", 13), pr("passed", 13))).toEqual([]);
    expect(await endsOf(pr(null), pr(null), pr(null))).toEqual([]);
    expect(await endsOf(pr("running"), pr("passed"), "none", pr("passed"), pr("passed"))).toEqual([]);
  });

  it("com um teste falho e o resto rodando, continua olhando de perto; ao terminar, confirma logo", async () => {
    const { now, read, ends, watch } = setup(pr("failed", 12, { end: null }));
    watch.add("a", "/loja");
    await pass(PR_WAITS.soon * 3);
    expect(read).toHaveBeenCalledTimes(4);
    now.read = pr("failed");
    await pass(PR_WAITS.soon + PR_WAITS.confirm);
    expect(ends).toHaveLength(1);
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
