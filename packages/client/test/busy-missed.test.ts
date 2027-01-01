import { describe, expect, it } from "vitest";
import { setLang } from "../src/i18n";
import { BusyMissed, missedText } from "../src/office/busy-missed";

setLang("pt-BR");

describe("o que chegou durante o Ocupado (#106)", () => {
  it("resume no singular e no plural, e nada quando não chegou nada", () => {
    expect(missedText({ mentions: 0, privates: 0 })).toBeNull();
    expect(missedText({ mentions: 2, privates: 1 })).toBe("Enquanto você estava ocupado: 2 menções e 1 mensagem privada");
    expect(missedText({ mentions: 1, privates: 0 })).toBe("Enquanto você estava ocupado: 1 menção");
    expect(missedText({ mentions: 0, privates: 3 })).toBe("Enquanto você estava ocupado: 3 mensagens privadas");
  });

  it("em foco (#177), o resumo fala do foco, e no fim do tempo diz que acabou mesmo sem ter chegado nada", () => {
    expect(missedText({ mentions: 2, privates: 1 }, "focus")).toBe("Enquanto você estava em foco: 2 menções e 1 mensagem privada");
    expect(missedText({ mentions: 0, privates: 0 }, "focus")).toBeNull();
    expect(missedText({ mentions: 1, privates: 0 }, "timeUp")).toBe("Seu tempo de foco acabou. Enquanto isso: 1 menção");
    expect(missedText({ mentions: 0, privates: 0 }, "timeUp")).toBe("Seu tempo de foco acabou");
  });

  it("take devolve e zera", () => {
    const missed = new BusyMissed();
    missed.mention();
    missed.privateMessage();
    expect(missed.take()).toEqual({ mentions: 1, privates: 1 });
    expect(missed.take()).toEqual({ mentions: 0, privates: 0 });
  });
});
