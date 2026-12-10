import { FEATURE_REACTIONS, FEATURE_STATUS, FEATURE_TYPING, type Reaction } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { canSendReactions, dispatchReaction, reactionForKey, ReactionGate } from "../src/game/reaction-keys";

describe("teclas das reações (#59)", () => {
  it("mapeia 1 a 5 (topo e teclado numérico) na ordem das reações", () => {
    expect(reactionForKey("1", "Digit1", false)).toBe("thumbs");
    expect(reactionForKey("2", "Digit2", false)).toBe("heart");
    expect(reactionForKey("3", "Digit3", false)).toBe("laugh");
    expect(reactionForKey("4", "Digit4", false)).toBe("party");
    expect(reactionForKey("5", "Digit5", false)).toBe("coffee");
    expect(reactionForKey("5", "Numpad5", false)).toBe("coffee");
    expect(reactionForKey("End", "Numpad1", false)).toBe("thumbs");
  });

  it("ignora repetição ao segurar a tecla, teclas fora de 1 a 5 e teclado desligado", () => {
    expect(reactionForKey("1", "Digit1", true)).toBeNull();
    expect(reactionForKey("6", "Digit6", false)).toBeNull();
    expect(reactionForKey("0", "Digit0", false)).toBeNull();
    expect(reactionForKey("a", "KeyA", false)).toBeNull();
    expect(reactionForKey("1", "Digit1", false, false)).toBeNull();
    expect(reactionForKey("5", "Numpad5", false, false)).toBeNull();
  });

  it("sem FEATURE_REACTIONS (servidor antigo), nada é desenhado nem enviado", () => {
    const shown: Reaction[] = [];
    const sent: Reaction[] = [];
    expect(canSendReactions([FEATURE_TYPING, FEATURE_STATUS])).toBe(false);
    expect(dispatchReaction([FEATURE_TYPING, FEATURE_STATUS], "thumbs", (r) => shown.push(r), (r) => sent.push(r))).toBe(false);
    expect(shown).toEqual([]);
    expect(sent).toEqual([]);

    expect(canSendReactions([FEATURE_TYPING, FEATURE_STATUS, FEATURE_REACTIONS])).toBe(true);
    expect(dispatchReaction([FEATURE_REACTIONS], "heart", (r) => shown.push(r), (r) => sent.push(r))).toBe(true);
    expect(shown).toEqual(["heart"]);
    expect(sent).toEqual(["heart"]);
  });
});

describe("limite de reações no próprio app (#59)", () => {
  it("deixa 2 por segundo, como o servidor, para a sua tela mostrar o mesmo que a dos outros", () => {
    const gate = new ReactionGate();
    expect(gate.allow(0)).toBe(true);
    expect(gate.allow(100)).toBe(true);
    expect(gate.allow(200)).toBe(false);
    expect(gate.allow(999)).toBe(false);
    expect(gate.allow(1000)).toBe(true);
    expect(gate.allow(1100)).toBe(true);
    expect(gate.allow(1150)).toBe(false);
  });
});
