import { describe, expect, it } from "vitest";
import { menuAfterKey, menuAfterStackClick, officeItems, toggleMenu } from "../src/office/menu-state";

describe("os menus da pilha do escritório", () => {
  it("clicar no mesmo menu fecha; no outro, troca", () => {
    expect(toggleMenu(null, "agent")).toBe("agent");
    expect(toggleMenu("agent", "agent")).toBe(null);
    expect(toggleMenu("agent", "office")).toBe("office");
  });

  it("Esc fecha o menu, menos com o foco num campo (ali o Esc é do campo)", () => {
    expect(menuAfterKey("agent", "Escape", false)).toBe(null);
    expect(menuAfterKey("agent", "Escape", true)).toBe("agent");
    expect(menuAfterKey("office", "a", false)).toBe("office");
  });

  it("o menu Escritório só mostra o que a pessoa pode usar, sem buraco", () => {
    expect(officeItems({ desk: { closed: false }, status: false })).toEqual(["mesa", "menu"]);
    expect(officeItems({ desk: null, status: false })).toEqual(["menu"]);
    expect(officeItems({ desk: null, status: true })).toEqual(["status", "menu"]);
    expect(officeItems({ desk: { closed: false }, status: true })).toEqual(["status", "mesa", "menu"]);
    expect(officeItems({ desk: { closed: false }, status: true, note: true })).toEqual(["status", "recado", "mesa", "menu"]);
    expect(officeItems({ desk: { closed: false }, status: true, note: true, schedule: true })).toEqual(["status", "recado", "mesa", "reunioes", "menu"]);
    expect(officeItems({ desk: null, status: false, schedule: true })).toEqual(["reunioes", "menu"]);
    // Decorar (#127), só para quem pode, antes do último.
    expect(officeItems({ desk: null, status: false, schedule: true, decor: true })).toEqual(["reunioes", "decorar", "menu"]);
  });

  it("abrir o Personalizar ou Meus agentes fecha o menu aberto (um Esc não fecha duas coisas)", () => {
    expect(menuAfterStackClick("office", "customize")).toBe(null);
    expect(menuAfterStackClick("agent", "own")).toBe(null);
    expect(menuAfterStackClick("office", "office")).toBe(null);
    expect(menuAfterStackClick("office", "agent")).toBe("agent");
    expect(menuAfterStackClick(null, "office")).toBe("office");
  });
});
