import { describe, expect, it } from "vitest";
import { TYPING_HEARTBEAT_MS, TYPING_IDLE_MS, TypingSignal } from "../src/office/typing-signal";

const signal = () => {
  const sent: boolean[] = [];
  return { sent, typing: new TypingSignal((active) => sent.push(active)) };
};

describe("o aviso de digitando (#57)", () => {
  it("avisa ao começar, repete a cada 3 s e avisa ao apagar", () => {
    const { sent, typing } = signal();
    typing.input(true, "oi", 0);
    expect(sent).toEqual([true]);
    typing.input(true, "oi!", 100);
    expect(sent).toEqual([true]);
    typing.tick(TYPING_HEARTBEAT_MS);
    expect(sent).toEqual([true, true]);
    typing.input(true, "", 3100);
    expect(sent).toEqual([true, true, false]);
  });

  it("só espaços ou invisíveis, ou sem foco, não é digitar", () => {
    const { sent, typing } = signal();
    typing.input(true, "   ", 0);
    typing.input(true, "​", 10);
    typing.input(false, "oi", 20);
    expect(sent).toEqual([]);
  });

  it("parado 5 s deixa de digitar, e mexer de novo volta", () => {
    const { sent, typing } = signal();
    typing.input(true, "oi", 0);
    typing.tick(TYPING_IDLE_MS - 1);
    expect(sent).toEqual([true, true]); // o heartbeat dos 3 s
    typing.tick(TYPING_IDLE_MS);
    expect(sent).toEqual([true, true, false]);
    typing.input(true, "oi!", 6000);
    expect(sent).toEqual([true, true, false, true]);
  });

  it("depois de enviar (o chat avisa com o rascunho vazio) nenhum heartbeat sai", () => {
    const { sent, typing } = signal();
    typing.input(true, "oi", 0);
    typing.input(true, "", 2900);
    typing.tick(3000);
    typing.tick(6000);
    expect(sent).toEqual([true, false]);
  });
});
