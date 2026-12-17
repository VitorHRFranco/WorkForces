import { describe, expect, it } from "vitest";
import { AgentHello, AgentInfo, LocalInfo } from "../src/index.js";

const AGENT = "0b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4b";
const messages = {
  hello: [AgentHello, { type: "hello", protocol: 2, kind: "agent", agentId: AGENT, label: "loja", cols: 80, rows: 24 }],
  agente: [AgentInfo, { id: AGENT, ownerId: 1, ownerName: "ana", label: "loja", status: "idle", connected: true, ownerAway: false }],
  local: [LocalInfo, { type: "info", agentId: AGENT, label: null, office: null, cols: 80, rows: 24, state: "idle" }],
} as const;

describe("qual IA é o agente (#9)", () => {
  for (const [name, [schema, message]] of Object.entries(messages)) {
    it(`${name}: opcional; uma IA que este lado não conhece não derruba a mensagem`, () => {
      expect(schema.parse(message).ai).toBeUndefined();
      expect(schema.parse({ ...message, ai: "gemini" }).ai).toBe("gemini");
      expect(schema.parse({ ...message, ai: "outra" }).ai).toBeUndefined();
    });
  }
});
