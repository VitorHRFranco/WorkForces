import { describe, expect, it } from "vitest";
import { chatDraft, countUnread, formatChatTime, msUntilNextDay, unreadLabel } from "../src/office/chat-format";
import { setLang } from "../src/i18n";

// Os textos esperados aqui estão em português.
setLang("pt-BR");

describe("chatDraft", () => {
  it("manda o texto limpo, que o servidor aceita", () => {
    expect(chatDraft("  bom dia  ")).toBe("bom dia");
    expect(chatDraft("")).toBeNull();
    expect(chatDraft("   ")).toBeNull();
    expect(chatDraft("\u200b \u2800")).toBeNull();
    expect(chatDraft("oi\u200b")).toBe("oi\u200b");
    expect(chatDraft("a\nb\tc")).toBe("a b c");
    expect(chatDraft("\u001b[31mvermelho")).toBe("[31mvermelho");
    expect(chatDraft("x".repeat(1200))).toHaveLength(1000);
    expect(chatDraft(`${"a".repeat(999)} b`)).toBe("a".repeat(999));
  });

  it("troca por espaço o que o servidor recusa além do controle comum", () => {
    expect(chatDraft("oi\u2028x")).toBe("oi x");
    expect(chatDraft("a\u202eb")).toBe("a b");
    expect(chatDraft("a\ud800b")).toBe("a b");
  });
});

describe("formatChatTime", () => {
  it("mostra só hora e minuto no mesmo dia, e data curta em outro dia (#61)", () => {
    const today = new Date(2026, 11, 9, 10, 0).getTime();
    expect(formatChatTime(new Date(2026, 11, 9, 0, 1).getTime(), today)).toMatch(/^\d{2}:\d{2}$/);
    expect(formatChatTime(new Date(2026, 11, 8, 23, 59).getTime(), today)).toBe("08/12 23:59");
  });
});

describe("mensagens não lidas", () => {
  it("conta as que chegaram depois da última vista; sem nenhuma vista, conta todas", () => {
    expect(countUnread([{ id: 1 }, { id: 2 }, { id: 3 }], 1)).toBe(2);
    expect(countUnread([], null)).toBe(0);
    expect(countUnread([{ id: 1 }], null)).toBe(1);
    expect(countUnread([{ id: 1 }, { id: 2 }], 2)).toBe(0); // com o chat aberto, o visto acompanha a última
  });

  it("o selo para em 99+", () => {
    expect(unreadLabel(5)).toBe("5");
    expect(unreadLabel(99)).toBe("99");
    expect(unreadLabel(120)).toBe("99+");
  });
});

describe("msUntilNextDay (#64)", () => {
  it("conta até a próxima meia-noite local, para o chat parado redesenhar as datas na virada do dia", () => {
    expect(msUntilNextDay(new Date(2026, 11, 9, 23, 59, 30).getTime())).toBe(30_000);
    expect(msUntilNextDay(new Date(2026, 11, 9, 0, 0, 0).getTime())).toBe(24 * 3_600_000);
    expect(msUntilNextDay(new Date(2026, 11, 31, 12, 0, 0).getTime())).toBe(12 * 3_600_000);
  });
});
