import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeStats, type StatTotals } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../src/db.js";
import { OfficeStats, STATS_KEEP_HOURS } from "../src/realtime/stats.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
/** O começo de uma hora qualquer. */
const START = 500_000 * HOUR;

const open: Db[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const db of open.splice(0)) if (db.open) db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(file = ":memory:", at = START) {
  const db = openDb(file);
  open.push(db);
  const clock = { now: at };
  const logs: string[] = [];
  const stats = new OfficeStats(db, () => clock.now, (message) => logs.push(message));
  /** Passa o tempo como o servidor: uma conta a cada 30 s. */
  const run = (ms: number) => {
    for (let left = ms; left > 0; left -= 30_000) {
      clock.now += Math.min(left, 30_000);
      stats.tick();
    }
  };
  const total = (): StatTotals => stats.read().hours.reduce((sum, { values }) => mergeStats(sum, values), stats.read().older);
  return { db, clock, logs, stats, run, total };
}

describe("OfficeStats (#176)", () => {
  it("soma o tempo de cada agente: três por uma hora são três horas, e guarda quantos ao mesmo tempo", () => {
    const { stats, run, total } = setup();
    stats.agents(3);
    run(HOUR);
    stats.agents(1);
    run(10 * MIN);
    stats.agents(0);
    run(HOUR);
    expect(total()).toEqual({ agentMs: 3 * HOUR + 10 * MIN, agentsAtOnce: 3 });
  });

  it("a virada da hora divide o tempo, e quem continua vale também na hora nova", () => {
    const { stats, run } = setup(":memory:", START + 50 * MIN);
    stats.agents(2);
    stats.people(4);
    run(15 * MIN);
    expect(stats.read().hours).toEqual([
      { hour: 500_000, values: { agentMs: 20 * MIN, agentsAtOnce: 2, people: 4 } },
      { hour: 500_001, values: { agentMs: 10 * MIN, agentsAtOnce: 2, people: 4 } },
    ]);
  });

  it("computador que dormiu ou relógio que voltou não somam nada", () => {
    const { clock, stats, run, total } = setup();
    stats.agents(1);
    run(MIN);
    clock.now += 8 * HOUR;
    stats.tick();
    expect(total().agentMs).toBe(MIN);
    clock.now -= 3 * HOUR;
    stats.tick();
    run(MIN);
    expect(total().agentMs).toBe(2 * MIN);
  });

  it("uma pausa de até 10 s é a mesma conversa; maior, começa outra", () => {
    const { clock, stats, total } = setup();
    stats.spoke();
    clock.now += 9_000;
    stats.spoke();
    expect(total().talkMs).toBe(9_020);
    clock.now += 11_000;
    stats.spoke();
    expect(total().talkMs).toBe(9_040);
  });

  it("duas conversas ao mesmo tempo contam uma vez só", () => {
    const { clock, stats, total } = setup();
    for (let i = 0; i < 50; i++) {
      stats.spoke();
      stats.spoke();
      clock.now += 20;
    }
    expect(total().talkMs).toBeLessThanOrEqual(1_020);
    expect(total().talkMs).toBeGreaterThanOrEqual(980);
  });

  it("conta cada reunião que começa e o tempo delas", () => {
    const { stats, run, total } = setup();
    stats.meetings(1);
    run(5 * MIN);
    stats.meetings(2);
    run(5 * MIN);
    stats.meetings(2);
    stats.meetings(0);
    run(5 * MIN);
    stats.meetings(1);
    expect(total()).toEqual({ meetings: 3, meetingMs: 15 * MIN });
  });

  it("conta mensagens e cada reação", () => {
    const { stats, total } = setup();
    stats.message();
    stats.message();
    stats.reacted("coffee");
    expect(total()).toEqual({ messages: 2, "react:coffee": 1 });
  });

  it("o recorde de gente junta nunca diminui", () => {
    const { stats, total } = setup();
    for (const online of [2, 6, 1]) stats.people(online);
    expect(total().people).toBe(6);
  });

  it("reabrir o banco mantém os números e o dia em que a conta começou", () => {
    const dir = mkdtempSync(join(tmpdir(), "wf-stats-"));
    dirs.push(dir);
    const file = join(dir, "office.db");
    const first = setup(file);
    first.stats.agents(1);
    first.stats.message();
    first.run(10 * MIN);
    first.stats.message();
    first.stats.tick();
    first.db.close();
    const again = setup(file, START + 2 * HOUR);
    expect(again.stats.read()).toEqual({ since: START, hours: [{ hour: 500_000, values: { agentMs: 10 * MIN, agentsAtOnce: 1, messages: 2 } }], older: {} });
    again.stats.message();
    expect(again.total().messages).toBe(3);
  });

  it("o que passou do prazo vira um total só, sem mudar a soma nem o recorde", () => {
    const { clock, db, stats, run, total } = setup();
    stats.agents(2);
    run(30 * MIN);
    stats.agents(0);
    clock.now = START + (STATS_KEEP_HOURS + 1) * HOUR;
    stats.message();
    stats.tick();
    const { hours, older } = stats.read();
    expect(hours.map(({ hour }) => hour)).toEqual([500_000 + STATS_KEEP_HOURS + 1]);
    expect(older).toEqual({ agentMs: HOUR, agentsAtOnce: 2 });
    expect(total()).toEqual({ agentMs: HOUR, agentsAtOnce: 2, messages: 1 });
    expect(db.prepare("select count(*) as n from office_stats where hour = 500000").get()).toEqual({ n: 0 });
  });

  it("um banco que não grava não derruba o escritório, e avisa no log uma vez", () => {
    const { db, logs, stats, run, total } = setup();
    db.exec("drop table office_stats");
    stats.message();
    run(5 * MIN);
    expect(total().messages).toBe(1);
    expect(logs).toHaveLength(1);
  });
});
