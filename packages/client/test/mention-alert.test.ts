import { describe, expect, it } from "vitest";
import { shouldAlert } from "../src/office/mention-alert";

describe("aviso de menção (#61)", () => {
  const me = { id: 1, name: "ana" };

  it("avisa quando outra pessoa menciona o usuário", () => {
    expect(shouldAlert({ id: 1, fromId: 2, name: "bruno", text: "@Ana oi", at: 0 }, me)).toBe(true);
  });

  it("não avisa a própria mensagem, nem sem menção, nem sem usuário", () => {
    expect(shouldAlert({ id: 1, fromId: 1, name: "ana", text: "@Ana oi", at: 0 }, me)).toBe(false);
    expect(shouldAlert({ id: 1, fromId: 2, name: "bruno", text: "bom dia", at: 0 }, me)).toBe(false);
    expect(shouldAlert({ id: 1, fromId: 2, name: "bruno", text: "@Ana oi", at: 0 }, null)).toBe(false);
  });
});
