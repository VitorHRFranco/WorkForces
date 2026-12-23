import { describe, expect, it } from "vitest";
import { tabAction, type TabContext } from "../src/office/tab-key";

const TAB = { key: "Tab", shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, repeat: false };
const OFFICE: TabContext = { ready: true, choosing: false, modal: false, typing: false };

describe("o Tab no escritório (#117)", () => {
  it("alterna a lista de quem está online", () => {
    expect(tabAction(TAB, OFFICE)).toBe("toggle");
  });

  it("outra tecla não é com ele", () => {
    expect(tabAction({ ...TAB, key: "Enter" }, OFFICE)).toBeNull();
  });

  it.each(["shiftKey", "repeat"] as const)("com %s, não alterna nem move o foco", (field) => {
    expect(tabAction({ ...TAB, [field]: true }, OFFICE)).toBe("block");
  });

  it("escolhendo a mesa, não abre a lista nem move o foco", () => {
    expect(tabAction(TAB, { ...OFFICE, choosing: true })).toBe("block");
  });

  it.each(["ctrlKey", "altKey", "metaKey"] as const)("com %s, a tecla fica como está", (field) => {
    expect(tabAction({ ...TAB, [field]: true }, OFFICE)).toBe("pass");
  });

  it.each([{ ready: false }, { modal: true }, { typing: true }])("a tecla é de quem está na frente: %o", (over) => {
    expect(tabAction(TAB, { ...OFFICE, ...over })).toBe("pass");
    expect(tabAction({ ...TAB, shiftKey: true, repeat: true }, { ...OFFICE, choosing: true, ...over })).toBe("pass");
  });
});
