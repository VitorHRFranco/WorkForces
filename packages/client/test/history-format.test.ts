import type { DayHistory } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { setLang } from "../src/i18n";
import { agentEvents, agentLines, durationLabel, linesText, recentDays, timelineSegments, totalWorking } from "../src/office/history-format";

const HOUR = 3_600_000;
const MIN = 60_000;

describe("durationLabel (#74)", () => {
  it("formata horas e minutos, só minutos e menos de 1 min em pt-BR", () => {
    setLang("pt-BR");
    expect(durationLabel(15_600_000)).toBe("4 h 20 min");
    expect(durationLabel(35 * MIN)).toBe("35 min");
    expect(durationLabel(2 * HOUR)).toBe("2 h");
    expect(durationLabel(10_000)).toBe("menos de 1 min");
    expect(durationLabel(0)).toBe("0 min");
  });

  it("respeita o idioma inglês", () => {
    setLang("en");
    expect(durationLabel(15_600_000)).toBe("4 h 20 min");
    expect(durationLabel(35 * MIN)).toBe("35 min");
    expect(durationLabel(10_000)).toBe("less than 1 min");
    setLang("pt-BR");
  });
});

describe("timelineSegments (#74)", () => {
  it("converte das 6:00 às 12:00 em left 25% e width 25%", () => {
    const dayStart = new Date(2026, 11, 11, 0, 0, 0, 0).getTime();
    const segments = timelineSegments(
      [{ state: "working", from: dayStart + 6 * HOUR, to: dayStart + 12 * HOUR }],
      dayStart,
    );
    expect(segments).toEqual([{ left: 25, width: 25, state: "working" }]);
  });

  it("recorta ao intervalo do dia e ignora períodos invertidos ou vazios", () => {
    const dayStart = new Date(2026, 11, 11, 0, 0, 0, 0).getTime();
    const segments = timelineSegments(
      [
        { state: "working", from: dayStart + 10 * HOUR, to: dayStart + 9 * HOUR },
        { state: "idle", from: dayStart - HOUR, to: dayStart + 6 * HOUR },
        { state: "working", from: dayStart + 18 * HOUR, to: dayStart + 26 * HOUR },
      ],
      dayStart,
    );
    expect(segments).toEqual([
      { left: 0, width: 25, state: "idle" },
      { left: 75, width: 25, state: "working" },
    ]);
  });
});

describe("totalWorking (#74)", () => {
  it("soma apenas os períodos working de todos os agentes do dia", () => {
    const t0 = new Date(2026, 11, 11, 9, 0, 0, 0).getTime();
    const day: DayHistory = {
      day: "2026-12-11",
      agents: [
        {
          agentId: "a1",
          alias: "loja",
          folder: "/p/loja",
          intervals: [
            { state: "working", from: t0, to: t0 + 30 * MIN },
            { state: "idle", from: t0 + 30 * MIN, to: t0 + 50 * MIN },
            { state: "working", from: t0 + 50 * MIN, to: t0 + 65 * MIN },
          ],
        },
        {
          agentId: "a2",
          alias: "api",
          folder: "/p/api",
          intervals: [
            { state: "idle", from: t0, to: t0 + 40 * MIN },
            { state: "working", from: t0 + 40 * MIN, to: t0 + 55 * MIN },
          ],
        },
      ],
    };
    expect(totalWorking(day)).toBe(60 * MIN);
  });
});

describe("agentEvents e recentDays (#74)", () => {
  it("monta chamado, trabalhou, parado e terminou conforme o estado aberto", () => {
    const t0 = new Date(2026, 11, 11, 9, 0, 0, 0).getTime();
    const intervals = [
      { state: "working" as const, from: t0, to: t0 + 30 * MIN },
      { state: "idle" as const, from: t0 + 30 * MIN, to: t0 + 40 * MIN },
    ];
    expect(agentEvents(intervals, false)).toEqual([
      { kind: "called", from: t0 },
      { kind: "worked", from: t0, to: t0 + 30 * MIN },
      { kind: "idle", from: t0 + 30 * MIN, to: t0 + 40 * MIN },
      { kind: "closed", from: t0 + 40 * MIN },
    ]);
    expect(agentEvents(intervals, true).map((event) => event.kind)).toEqual(["called", "worked", "idle"]);
  });

  it("recentDays devolve hoje e os 6 dias anteriores", () => {
    const now = new Date(2026, 11, 11, 15, 0, 0, 0).getTime();
    expect(recentDays(now)).toEqual([
      "2026-12-11",
      "2026-12-10",
      "2026-12-09",
      "2026-12-08",
      "2026-12-07",
      "2026-12-06",
      "2026-12-05",
    ]);
  });
});

describe("agentEvents: várias sessões no dia (#74)", () => {
  it("um buraco entre períodos é um 'terminou' e um novo 'chamado'", () => {
    const intervals = [
      { state: "working" as const, from: 1_000, to: 5_000 },
      { state: "idle" as const, from: 5_000, to: 9_000 },
      { state: "working" as const, from: 20_000, to: 30_000 },
    ];
    expect(agentEvents(intervals, true).map((event) => [event.kind, event.from])).toEqual([
      ["called", 1_000],
      ["worked", 1_000],
      ["idle", 5_000],
      ["closed", 9_000],
      ["called", 20_000],
      ["worked", 20_000],
    ]);
    expect(agentEvents(intervals, false).at(-1)).toEqual({ kind: "closed", from: 30_000 });
  });
});

describe("agentEvents: período que cruza a meia-noite (#74)", () => {
  it("na borda do dia não há chamado nem terminou: o agente continuou aberto de um dia para o outro", () => {
    const dayStart = 1_000_000;
    const dayEnd = dayStart + 86_400_000;
    // Ontem, das 23:50 até a meia-noite; hoje, da meia-noite às 0:10.
    const yesterday = [{ state: "working" as const, from: dayEnd - 600_000, to: dayEnd }];
    const today = [{ state: "working" as const, from: dayStart, to: dayStart + 600_000 }];
    expect(agentEvents(yesterday, false, { dayStart: dayEnd - 86_400_000, dayEnd }).map((event) => event.kind)).toEqual(["called", "worked"]);
    expect(agentEvents(today, false, { dayStart, dayEnd }).map((event) => event.kind)).toEqual(["worked", "closed"]);
  });
});

describe("linhas e quem usou (#172)", () => {
  const work = (from: number, extra = {}) => ({ state: "working" as const, from, to: from + MIN, ...extra });

  it("o evento de trabalho leva as linhas e as pessoas do período", () => {
    const lines = { added: 120, removed: 34 };
    const by = [{ userId: 7, name: "Bia" }];
    const events = agentEvents([work(HOUR, { lines, by }), { state: "idle", from: HOUR + MIN, to: 2 * HOUR }], true);
    expect(events.map(({ kind, lines, by }) => [kind, lines, by])).toEqual([["called", undefined, undefined], ["worked", lines, by], ["idle", undefined, undefined]]);
  });

  it("o total do dia soma os períodos; sem número nenhum, não há total", () => {
    expect(agentLines([work(0, { lines: { added: 120, removed: 34 } }), work(HOUR), work(2 * HOUR, { lines: { added: 198, removed: 62, together: true } })])).toEqual({ added: 318, removed: 96 });
    expect(agentLines([work(0)])).toBeNull();
  });

  it("os números seguem o idioma", () => {
    setLang("pt-BR");
    expect(linesText({ added: 1234, removed: 0 })).toEqual({ added: "+1.234", removed: "\u22120" });
    setLang("en");
    expect(linesText({ added: 1234, removed: 56 })).toEqual({ added: "+1,234", removed: "\u221256" });
    setLang("pt-BR");
  });
});
