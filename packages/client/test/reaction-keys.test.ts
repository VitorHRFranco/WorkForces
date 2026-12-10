import { FEATURE_REACTIONS, FEATURE_STATUS, FEATURE_TYPING, type Reaction } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { REACTION_MARGIN_MS, REACTIONS_PER_SECOND, canSendReactions, dispatchReaction, reactionForKey, ReactionGate } from "../src/game/reaction-keys";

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
    expect(dispatchReaction([FEATURE_TYPING, FEATURE_STATUS], "thumbs", (r) => shown.push(r), (r) => (sent.push(r), true))).toBe(false);
    expect(shown).toEqual([]);
    expect(sent).toEqual([]);

    expect(canSendReactions([FEATURE_TYPING, FEATURE_STATUS, FEATURE_REACTIONS])).toBe(true);
    expect(dispatchReaction([FEATURE_REACTIONS], "heart", (r) => shown.push(r), (r) => (sent.push(r), true))).toBe(true);
    expect(shown).toEqual(["heart"]);
    expect(sent).toEqual(["heart"]);
  });

  it("não desenha a própria reação quando o envio não aconteceu (reconectando): ela só apareceria para você (#66)", () => {
    const shown: string[] = [];
    expect(dispatchReaction([FEATURE_REACTIONS], "party", (r) => shown.push(r), () => false)).toBe(false);
    expect(shown).toEqual([]);
  });
});

describe("limite de reações no próprio app (#59)", () => {
  it("deixa 2 por segundo, como o servidor, para a sua tela mostrar o mesmo que a dos outros", () => {
    const gate = new ReactionGate();
    expect(gate.allow(0)).toBe(true);
    expect(gate.allow(100)).toBe(true);
    expect(gate.allow(200)).toBe(false);
    // Uma folga além de 1 s (#66): a rede pode aproximar duas reações no caminho até o servidor.
    expect(gate.allow(1000)).toBe(false);
    expect(gate.allow(1000 + REACTION_MARGIN_MS - 1)).toBe(false);
    expect(gate.allow(1000 + REACTION_MARGIN_MS)).toBe(true);
  });

  it("com até REACTION_MARGIN_MS de variação na rede, o servidor (janela fixa pela chegada) aceita tudo o que o app mostrou (#66)", () => {
    // O MessageRate do servidor: a janela começa na primeira mensagem depois da anterior expirar.
    const server = () => {
      let start = Number.NEGATIVE_INFINITY;
      let count = 0;
      return (now: number) => {
        if (now - start >= 1000) (start = now), (count = 0);
        return ++count <= REACTIONS_PER_SECOND;
      };
    };
    let seed = 7;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let run = 0; run < 200; run++) {
      const gate = new ReactionGate();
      const sent: number[] = [];
      for (let t = 0; t < 10_000; t += Math.floor(random() * 300)) if (gate.allow(t)) sent.push(t);
      const arrivals = sent.map((t) => t + random() * (REACTION_MARGIN_MS - 1));
      // A rede não troca a ordem (TCP): cada chegada é depois da anterior.
      for (let i = 1; i < arrivals.length; i++) arrivals[i] = Math.max(arrivals[i]!, arrivals[i - 1]!);
      const allow = server();
      expect(arrivals.every((at) => allow(at))).toBe(true);
    }
  });
});
