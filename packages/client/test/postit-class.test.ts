import { describe, expect, it } from "vitest";
import { postItClass } from "../src/theme/postit-class";

describe("postItClass", () => {
  it("o tamanho padrão é o pequeno", () => {
    expect(postItClass({ paper: "amarelo" })).toBe("wf-postit wf-pequeno wf-p-amarelo");
  });

  it("escolhido e classe extra vêm no fim", () => {
    expect(postItClass({ paper: "rosa", size: "menu", chosen: true, extra: "x" })).toBe("wf-postit wf-menu wf-p-rosa is-chosen x");
  });

  it("chosen false não marca", () => {
    expect(postItClass({ paper: "azul", chosen: false })).toBe("wf-postit wf-pequeno wf-p-azul");
  });
});
