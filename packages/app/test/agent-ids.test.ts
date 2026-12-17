import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentIdStore, MAX_AGENT_IDS, type AgentKey } from "../src/agents/agent-ids.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-agent-ids-"));
  file = join(dir, "agent-ids.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const KEY: AgentKey = { office: "https://escritorio.exemplo", user: "ana", folder: "C:\\proj\\teste", label: "teste" };

describe("AgentIdStore", () => {
  it("chave desconhecida dá null", () => {
    expect(new AgentIdStore(file).get(KEY)).toBeNull();
  });

  it("guarda e outra instância lê do mesmo arquivo", () => {
    const id = randomUUID();
    new AgentIdStore(file).set(KEY, id);
    expect(new AgentIdStore(file).get(KEY)).toBe(id);
  });

  it("a mesma chave substitui o id", () => {
    const store = new AgentIdStore(file);
    store.set(KEY, randomUUID());
    const second = randomUUID();
    store.set(KEY, second);
    expect(store.get(KEY)).toBe(second);
  });

  it("guarda o nome que o dono deu, também depois de o agente ser chamado de novo (#83)", () => {
    const store = new AgentIdStore(file);
    const id = randomUUID();
    store.set(KEY, id);
    expect(store.nameOf(id)).toBeNull();
    store.rename(id, "Vitrine");
    store.set(KEY, id);
    expect(new AgentIdStore(file).nameOf(id)).toBe("Vitrine");
    expect(store.get(KEY)).toBe(id);
    store.set(KEY, randomUUID());
    expect(store.nameOf(id)).toBeNull();
  });

  it("outra pasta (ou conta) com o mesmo nome não reaproveita", () => {
    const store = new AgentIdStore(file);
    store.set(KEY, randomUUID());
    expect(store.get({ ...KEY, folder: "C:\\outra\\teste" })).toBeNull();
    expect(store.get({ ...KEY, user: "bia" })).toBeNull();
    expect(store.get({ ...KEY, office: "https://outro.exemplo" })).toBeNull();
  });

  it("arquivo ilegível vira vazio, com aviso no log", () => {
    writeFileSync(file, "{ isto não é json");
    const logs: string[] = [];
    expect(new AgentIdStore(file, (message) => logs.push(message)).get(KEY)).toBeNull();
    expect(logs).toHaveLength(1);
  });

  it("acima do teto, sai a mais antiga", () => {
    const store = new AgentIdStore(file);
    for (let i = 0; i <= MAX_AGENT_IDS; i++) store.set({ ...KEY, label: `teste ${i}` }, randomUUID());
    expect(store.get({ ...KEY, label: "teste 0" })).toBeNull();
    expect(store.get({ ...KEY, label: `teste ${MAX_AGENT_IDS}` })).not.toBeNull();
  });
});

describe("AgentIdStore.renameUser", () => {
  it("as identidades daquela conta passam para o nome novo; as de outro escritório ficam", () => {
    const store = new AgentIdStore(file);
    const id = randomUUID();
    const other = randomUUID();
    store.set(KEY, id);
    store.set({ ...KEY, office: "https://outro.exemplo" }, other);
    store.renameUser([KEY.office], "ana", "Chefe");
    expect(store.get({ ...KEY, user: "Chefe" })).toBe(id);
    expect(store.get(KEY)).toBeNull();
    expect(store.get({ ...KEY, office: "https://outro.exemplo" })).toBe(other);
  });

  it("cada IA tem a sua identidade; a guardada antes da #9, sem IA, é do Claude", () => {
    const store = new AgentIdStore(file);
    const [old, codex] = [randomUUID(), randomUUID()];
    store.set(KEY, old);
    store.set({ ...KEY, ai: "codex" }, codex);
    expect(store.get({ ...KEY, ai: "claude" })).toBe(old);
    expect(store.get({ ...KEY, ai: "codex" })).toBe(codex);
    expect(store.get({ ...KEY, ai: "gemini" })).toBeNull();
    const renewed = randomUUID();
    store.set({ ...KEY, ai: "claude" }, renewed);
    expect(store.get(KEY)).toBe(renewed);
  });
});
