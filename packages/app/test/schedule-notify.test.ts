import { describe, expect, it } from "vitest";
import { setAppLanguage } from "../src/i18n.js";
import { formatScheduleNotification } from "../src/schedule-notify.js";

describe("notificação do sistema para reuniões marcadas (#124)", () => {
  it("formata o título com o assunto nos três tipos e nos dois idiomas", () => {
    setAppLanguage("pt-BR");
    expect(formatScheduleNotification({ kind: "soon", title: "Daily", minutes: 3 })).toBe("Daily começa em 3 minutos");
    expect(formatScheduleNotification({ kind: "soon", title: "Daily", minutes: 1 })).toBe("Daily começa em 1 minuto");
    expect(formatScheduleNotification({ kind: "now", title: "Daily" })).toBe("Daily começou");
    expect(formatScheduleNotification({ kind: "cancelled", title: "Daily", name: "ana" })).toBe("ana cancelou Daily");

    setAppLanguage("en");
    expect(formatScheduleNotification({ kind: "soon", title: "Daily", minutes: 5 })).toBe("Daily starts in 5 minutes");
    expect(formatScheduleNotification({ kind: "soon", title: "Daily", minutes: 1 })).toBe("Daily starts in 1 minute");
    expect(formatScheduleNotification({ kind: "now", title: "Daily" })).toBe("Daily has started");
    expect(formatScheduleNotification({ kind: "cancelled", title: "Daily", name: "ana" })).toBe("ana cancelled Daily");
  });

  it("limpa caracteres de controle e bidi do assunto e do nome e corta no limite", () => {
    setAppLanguage("pt-BR");
    const dirtyTitle = `A\nB\r\t\u202e${"x".repeat(80)}`;
    const dirtyName = `an\x00a\u2028${"y".repeat(60)}`;
    const result = formatScheduleNotification({ kind: "cancelled", title: dirtyTitle, name: dirtyName });
    expect(result).not.toBeNull();
    expect(result).not.toMatch(/[\p{Cc}\p{Cf}\u2028\u2029]/u);
    expect(result).toBe(`${"ana" + "y".repeat(37)} cancelou ${"AB" + "x".repeat(58)}`);
  });

  it("rejeita payload inválido", () => {
    expect(formatScheduleNotification(null)).toBeNull();
    expect(formatScheduleNotification("texto")).toBeNull();
    expect(formatScheduleNotification({ kind: "other", title: "Daily" })).toBeNull();
    expect(formatScheduleNotification({ kind: "now", title: 123 })).toBeNull();
  });
});
