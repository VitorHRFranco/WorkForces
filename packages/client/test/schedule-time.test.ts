import { describe, expect, it } from "vitest";
import { setLang } from "../src/i18n";
import { defaultDraft, dstNotice, formatClock, minutesUntil, timeZoneLabel, toInstant, whenText } from "../src/office/schedule-time";

describe("horários de reuniões marcadas (#124)", () => {
  it("toInstant devolve null para data ou hora inválida", () => {
    for (const [day, time] of [
      ["", "14:00"],
      ["2026-05-10", ""],
      ["2026-02-29", "10:00"], // 2026 não é bissexto
      ["2026-02-30", "10:00"],
      ["2026-13-01", "10:00"],
      ["2026-04-31", "10:00"],
      ["2026-5-10", "10:00"],
      ["2026-05-10", "24:00"],
      ["2026-05-10", "12:60"],
      ["2026-05-10", "9:30"],
      ["abc", "def"],
    ]) {
      expect(toInstant(day!, time!, "America/Sao_Paulo"), `${day} ${time}`).toBeNull();
    }
  });

  it("toInstant converte corretamente em três fusos, inclusive verão e inverno em fuso com horário de verão", () => {
    // São Paulo (UTC-3 o ano todo)
    expect(toInstant("2026-06-15", "14:30", "America/Sao_Paulo")).toBe(Date.UTC(2026, 5, 15, 17, 30));
    // Tóquio (UTC+9 o ano todo)
    expect(toInstant("2026-06-15", "14:30", "Asia/Tokyo")).toBe(Date.UTC(2026, 5, 15, 5, 30));
    // Nova York no inverno (EST, UTC-5) e no verão (EDT, UTC-4)
    expect(toInstant("2026-01-15", "14:30", "America/New_York")).toBe(Date.UTC(2026, 0, 15, 19, 30));
    expect(toInstant("2026-07-15", "14:30", "America/New_York")).toBe(Date.UTC(2026, 6, 15, 18, 30));
  });

  it("na troca do horário de verão, avisa quando a hora não existe ou acontece duas vezes", () => {
    // Spring forward em Nova York: 2026-03-08 salta de 01:59 EST para 03:00 EDT.
    const gap = toInstant("2026-03-08", "02:30", "America/New_York");
    expect(gap).toBe(Date.UTC(2026, 2, 8, 7, 30)); // 03:30 EDT
    const gapInfo = dstNotice("2026-03-08", "02:30", gap!, "pt-BR", "America/New_York");
    expect(gapInfo).not.toBeNull();
    expect(gapInfo?.kind).toBe("gap");
    expect(gapInfo?.time).toBe(formatClock(gap!, "pt-BR", "America/New_York"));
    expect(gapInfo?.time).toContain("03:30");

    // Fall back em Nova York: 2026-11-01 tem 01:30 duas vezes (EDT e EST).
    const dup = toInstant("2026-11-01", "01:30", "America/New_York");
    expect(dup).toBe(Date.UTC(2026, 10, 1, 5, 30)); // primeira ocorrência: 01:30 EDT
    const dupInfo = dstNotice("2026-11-01", "01:30", dup!, "en", "America/New_York");
    expect(dupInfo).not.toBeNull();
    expect(dupInfo?.kind).toBe("ambiguous");
    expect(dupInfo?.zone).toMatch(/GMT-4|EDT/);

    // Dia comum não tem aviso de horário de verão.
    const normal = toInstant("2026-06-15", "14:30", "America/New_York")!;
    expect(dstNotice("2026-06-15", "14:30", normal, "pt-BR", "America/New_York")).toBeNull();

    // Hemisfério sul com offset positivo (Sydney: 2026-10-04 pula 02:00 AEST → 03:00 AEDT).
    const sydneyGap = toInstant("2026-10-04", "02:30", "Australia/Sydney");
    expect(sydneyGap).toBe(Date.UTC(2026, 9, 3, 16, 30)); // 03:30 AEDT
    expect(dstNotice("2026-10-04", "02:30", sydneyGap!, "pt-BR", "Australia/Sydney")?.kind).toBe("gap");
  });

  it("whenText formata hoje, amanhã e outros dias nos dois idiomas e em três fusos", () => {
    // 2026-01-01 18:00 UTC = 15:00 em São Paulo (1/1), 13:00 em Nova York (1/1), 03:00 em Tóquio (2/1).
    const now = Date.UTC(2026, 0, 1, 18, 0);
    const laterTodaySp = Date.UTC(2026, 0, 1, 20, 0); // 17:00 SP (1/1), 15:00 NY (1/1), 05:00 Tóquio (2/1)
    const tomorrowSp = Date.UTC(2026, 0, 2, 12, 30); // 09:30 SP (2/1), 07:30 NY (2/1), 21:30 Tóquio (2/1 - ainda hoje em Tóquio!)
    const nextWeekSp = Date.UTC(2026, 0, 5, 17, 0); // segunda 05/01 14:00 SP

    setLang("pt-BR");
    expect(whenText(laterTodaySp, now, undefined, "America/Sao_Paulo")).toBe("hoje às 17:00");
    expect(whenText(tomorrowSp, now, undefined, "America/Sao_Paulo")).toBe("amanhã às 09:30");
    expect(whenText(tomorrowSp, now, undefined, "Asia/Tokyo")).toBe("hoje às 21:30");
    expect(whenText(nextWeekSp, now, undefined, "America/Sao_Paulo")).toMatch(/seg\., 0?5\/0?1, às 14:00/);

    setLang("en");
    expect(whenText(laterTodaySp, now, undefined, "America/New_York")).toBe("today at 3:00 PM");
    expect(whenText(tomorrowSp, now, undefined, "America/New_York")).toBe("tomorrow at 7:30 AM");
    expect(whenText(nextWeekSp, now, undefined, "America/New_York")).toMatch(/Mon, 1\/5 at 12:00 PM/);
  });

  it("minutesUntil diz os minutos reais que faltam, sempre pelo menos 1", () => {
    const start = Date.UTC(2026, 5, 1, 15, 0);
    expect(minutesUntil(start, start - 5 * 60_000)).toBe(5);
    expect(minutesUntil(start, start - 3 * 60_000 + 1_000)).toBe(3);
    expect(minutesUntil(start, start - 61_000)).toBe(2);
    expect(minutesUntil(start, start - 40_000)).toBe(1);
    expect(minutesUntil(start, start)).toBe(1);
    expect(minutesUntil(start, start + 10_000)).toBe(1);
  });

  it("defaultDraft sugere a próxima meia hora cheia com folga e timeZoneLabel inclui o fuso", () => {
    // 14:00 SP → 14:30 SP
    expect(defaultDraft(Date.UTC(2026, 5, 15, 17, 0), "America/Sao_Paulo")).toEqual({ day: "2026-06-15", time: "14:30" });
    // 14:26 SP → 15:00 SP (menos de 5 min para 14:30)
    expect(defaultDraft(Date.UTC(2026, 5, 15, 17, 26), "America/Sao_Paulo")).toEqual({ day: "2026-06-15", time: "15:00" });
    // 23:45 SP → dia seguinte 00:00 SP
    expect(defaultDraft(Date.UTC(2026, 5, 16, 2, 45), "America/Sao_Paulo")).toEqual({ day: "2026-06-16", time: "00:00" });

    expect(timeZoneLabel(Date.UTC(2026, 5, 15, 17, 0), "pt-BR", "America/Sao_Paulo")).toContain("America/Sao_Paulo");
    expect(timeZoneLabel(Date.UTC(2026, 5, 15, 17, 0), "pt-BR", "America/Sao_Paulo")).toContain("GMT-3");
  });
});
