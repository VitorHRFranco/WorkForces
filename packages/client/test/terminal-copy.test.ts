import { describe, expect, it } from "vitest";
import { copyKeys, textMoved } from "../src/terminal/copy";

/** Um terminal com `selected` selecionado; guarda o que foi copiado e diz se a tecla segue para o programa. */
function setup(selected: boolean) {
  let has = selected;
  let copies = 0;
  const handler = copyKeys({ hasSelection: () => has, clearSelection: () => void (has = false) }, () => void copies++);
  const press = (key: string, extra: Partial<KeyboardEvent> = {}) =>
    handler({ type: "keydown", key, code: "KeyC", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false, preventDefault: () => {}, ...extra } as KeyboardEvent);
  return { press, copies: () => copies, select: () => void (has = true) };
}

describe("copyKeys (#170)", () => {
  it("segurar Ctrl+C com texto selecionado copia uma vez e não interrompe o agente; soltar e apertar de novo interrompe", () => {
    const t = setup(true);
    expect(t.press("c")).toBe(false);
    for (let i = 0; i < 5; i++) expect(t.press("c", { repeat: true })).toBe(false);
    expect(t.copies()).toBe(1);
    t.press("c", { type: "keyup" });
    expect(t.press("c")).toBe(true);
    expect(t.press("c", { repeat: true })).toBe(true);
    expect(t.copies()).toBe(1);
  });

  it("vale pela posição da tecla num teclado sem letras latinas, e pela letra nos outros", () => {
    expect(setup(true).press("с")).toBe(false); // o "с" do teclado russo
    expect(setup(true).press("j")).toBe(true); // Dvorak: a tecla do "c" escreve outra letra latina
    expect(setup(true).press("c", { code: "KeyI" })).toBe(false);
  });

  it("Ctrl+Shift+C nunca chega ao programa; AltGr e as outras teclas passam", () => {
    const t = setup(false);
    expect(t.press("C", { shiftKey: true })).toBe(false);
    expect(t.press("c", { altKey: true })).toBe(true);
    expect(t.press("v", { code: "KeyV" })).toBe(true);
    expect(t.press("c", { ctrlKey: false })).toBe(true);
  });
});

describe("textMoved (#170)", () => {
  const selection = { start: { x: 0, y: 3 }, end: { x: 5, y: 5 } };

  it("a seleção só perde o sentido quando uma linha dela mudou", () => {
    expect(textMoved(selection, [[3, "a"]])).toBe(true);
    expect(textMoved(selection, [[1, "a"], [5, "b"]])).toBe(true);
    expect(textMoved(selection, [])).toBe(false);
    expect(textMoved(selection, [[2, "a"], [6, "b"]])).toBe(false);
    expect(textMoved(undefined, [[3, "a"]])).toBe(false);
  });
});
