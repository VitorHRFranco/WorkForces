import type { OfficeStatsSent } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsView } from "../src/office/stats-view";

const HOUR = 3_600_000;
const zone = process.env.TZ;
beforeEach(() => void (process.env.TZ = "America/Sao_Paulo"));
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const at = (iso: string) => new Date(iso).getTime();
const hour = (iso: string, values: OfficeStatsSent["older"]) => ({ hour: at(iso) / HOUR, values });
const sent = (hours: OfficeStatsSent["hours"], older: OfficeStatsSent["older"] = {}): OfficeStatsSent => ({ type: "stats", since: at("2026-12-01T12:00:00Z"), hours, older });

describe("os números do escritório por período (#176)", () => {
  it("o dia vira à meia-noite de quem olha, e não à do servidor", () => {
    // 22 h e 23 h de ontem em São Paulo já são o dia 8 em Londres.
    const stats = sent([hour("2027-01-08T01:00:00Z", { agentMs: 10 }), hour("2027-01-08T02:00:00Z", { agentMs: 20 }), hour("2027-01-08T03:00:00Z", { agentMs: 5, people: 2 })]);
    const now = at("2027-01-08T15:00:00Z");
    expect(statsView(stats, now).today).toEqual({ agentMs: 5, people: 2 });
    process.env.TZ = "Europe/London";
    expect(statsView(stats, now).today).toEqual({ agentMs: 35, people: 2 });
  });

  it("7 dias são hoje e os 6 de antes, e Tudo é o que o servidor tem", () => {
    const stats = sent(
      [hour("2027-01-01T15:00:00Z", { agentMs: 100, people: 9 }), hour("2027-01-02T15:00:00Z", { agentMs: 30, people: 4 }), hour("2027-01-08T15:00:00Z", { agentMs: 5, people: 2 })],
      { agentMs: 1_000, people: 7, "react:heart": 3 },
    );
    const view = statsView(stats, at("2027-01-08T20:00:00Z"));
    expect(view.week).toEqual({ agentMs: 35, people: 4 });
    expect(view.all).toEqual({ agentMs: 1_135, people: 9, "react:heart": 3 });
  });

  it("sempre sete barras, do dia mais antigo até hoje, também nos dias vazios", () => {
    const { days } = statsView(sent([hour("2027-01-05T15:00:00Z", { agentMs: 50 }), hour("2027-01-08T15:00:00Z", { agentMs: 200 })]), at("2027-01-08T20:00:00Z"));
    expect(days.map(({ day }) => day)).toEqual(["2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]);
    expect(days.map(({ agentMs }) => agentMs)).toEqual([0, 0, 0, 50, 0, 0, 200]);
  });

  it("na semana em que o relógio muda, nenhum dia falta nem se repete", () => {
    process.env.TZ = "America/New_York";
    // O horário de verão de lá começou em 8 de março de 2026: esse dia tem 23 horas.
    const { days, week } = statsView(sent([hour("2026-03-08T04:00:00Z", { agentMs: 1 }), hour("2026-03-08T05:00:00Z", { agentMs: 2 }), hour("2026-03-09T03:00:00Z", { agentMs: 4 }), hour("2026-03-09T04:00:00Z", { agentMs: 8 })]), at("2026-03-10T16:00:00Z"));
    expect(days.map(({ day, agentMs }) => [day.slice(8), agentMs])).toEqual([["04", 0], ["05", 0], ["06", 0], ["07", 1], ["08", 6], ["09", 8], ["10", 0]]);
    expect(week).toEqual({ agentMs: 15 });
  });

  it("um escritório que acabou de começar não tem nada", () => {
    const view = statsView(sent([]), at("2027-01-08T20:00:00Z"));
    expect([view.today, view.week, view.all]).toEqual([{}, {}, {}]);
    expect(view.days.every(({ agentMs }) => agentMs === 0)).toBe(true);
  });
});
