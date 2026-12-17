import { describe, expect, it } from "vitest";
import { chooseAgent, labelFor } from "../src/agents/agent-choice.js";

const F = "C:\\proj\\teste";
const none = () => null;

describe("labelFor", () => {
  it("o primeiro é o apelido; os seguintes ganham o número", () => {
    expect(labelFor("teste", 1)).toBe("teste");
    expect(labelFor("teste", 2)).toBe("teste 2");
  });
});

describe("chooseAgent", () => {
  it("pasta sem conversa do Claude: nunca continua (o --continue falharia com No conversation found)", () => {
    expect(chooseAgent("teste", "claude", F, false, [], none)).toEqual({ label: "teste", agentId: null, resume: false });
  });

  it("nenhum aberto, nada guardado: teste, id novo, continua", () => {
    expect(chooseAgent("teste", "claude", F, true, [], none)).toEqual({ label: "teste", agentId: null, resume: true });
  });

  it("nenhum aberto, teste guardado: reaproveita e continua", () => {
    expect(chooseAgent("teste", "claude", F, true, [], (l) => (l === "teste" ? "A" : null))).toEqual({ label: "teste", agentId: "A", resume: true });
  });

  it("teste aberto: teste 2, sem continuar", () => {
    expect(chooseAgent("teste", "claude", F, true, [{ ai: "claude" as const, agentId: "A", label: "teste", folder: F }], none)).toEqual({ label: "teste 2", agentId: null, resume: false });
  });

  it("teste 2 aberto e teste guardado: volta a teste, sem continuar", () => {
    const open = [{ ai: "claude" as const, agentId: "B", label: "teste 2", folder: F }];
    expect(chooseAgent("teste", "claude", F, true, open, (l) => (l === "teste" ? "A" : null))).toEqual({ label: "teste", agentId: "A", resume: false });
  });

  it("aberto de outra pasta com o mesmo nome não conta", () => {
    expect(chooseAgent("teste", "claude", F, true, [{ ai: "claude" as const, agentId: "X", label: "teste", folder: "C:\\outra" }], none)).toEqual({ label: "teste", agentId: null, resume: true });
  });

  it("um id guardado que está aberto (em qualquer pasta) não é reaproveitado", () => {
    const open = [{ ai: "claude" as const, agentId: "A", label: "teste", folder: "C:\\outra" }];
    expect(chooseAgent("teste", "claude", F, true, open, () => "A").agentId).toBeNull();
  });

  it("registro antigo sem pasta não conta como aberto da pasta", () => {
    expect(chooseAgent("teste", "claude", F, true, [{ ai: "claude" as const, agentId: "Z", label: "teste", folder: null }], none)).toEqual({ label: "teste", agentId: null, resume: true });
  });

  it("teste e teste 2 abertos: teste 3", () => {
    const open = [
      { ai: "claude" as const, agentId: "A", label: "teste", folder: F },
      { ai: "claude" as const, agentId: "B", label: "teste 2", folder: F },
    ];
    expect(chooseAgent("teste", "claude", F, true, open, none).label).toBe("teste 3");
  });

  it("outra IA aberta na pasta ocupa o nome, mas não impede continuar a conversa desta (#9)", () => {
    const claude = [{ ai: "claude" as const, agentId: "A", label: "teste", folder: F }];
    expect(chooseAgent("teste", "codex", F, true, claude, none)).toEqual({ label: "teste 2", agentId: null, resume: true });
    const codex = [...claude, { ai: "codex" as const, agentId: "B", label: "teste 2", folder: F }];
    expect(chooseAgent("teste", "codex", F, true, codex, none)).toEqual({ label: "teste 3", agentId: null, resume: false });
  });
});
