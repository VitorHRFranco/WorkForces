import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SCHEDULE_AHEAD_MS, SCHEDULE_MINE_MAX, SCHEDULE_REMIND_MS } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../src/db.js";
import { Schedule } from "../src/realtime/schedule.js";

const MIN = 60_000;
const BASE = 1_800_000_000_000;
const ROOM = "reuniao";

const tempDirs: string[] = [];
const openDbs: Db[] = [];
afterEach(() => {
  for (const db of openDbs.splice(0)) db.close();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(file = ":memory:") {
  const db = openDb(file);
  openDbs.push(db);
  const addUser = (name: string) => {
    const info = db
      .prepare("insert into users (name, name_key, password_hash, created_at) values (?, ?, 'hash', 0)")
      .run(name, name.toLowerCase());
    return Number(info.lastInsertRowid);
  };
  const disable = (id: number) => db.prepare("update users set disabled_at = 1 where id = ?").run(id);
  return { db, schedule: new Schedule(db), addUser, disable };
}

describe("Schedule (#124)", () => {
  it("marca, detecta conflito na mesma sala e aceita em seguida ou noutra sala", () => {
    const { schedule, addUser } = setup();
    const ana = addUser("Ana");
    const bia = addUser("Bia");
    const caio = addUser("Caio");

    const first = schedule.create(ana, { room: ROOM, title: "Sprint", startsAt: BASE + 10 * MIN, minutes: 30, guests: [bia, ana, bia, 999] }, BASE);
    expect(first).toEqual({ result: "created", id: 1 });

    // Conflita com 1 minuto em comum na mesma sala; clash não vaza assunto, nomes nem id.
    const clash = schedule.create(caio, { room: ROOM, title: "Outra", startsAt: BASE + 39 * MIN, minutes: 15, guests: [] }, BASE);
    expect(clash).toEqual({ result: "clash", clash: { room: ROOM, startsAt: BASE + 10 * MIN, minutes: 30 } });
    expect(clash.result === "clash" && "id" in clash.clash).toBe(false);

    // Começar exatamente quando a primeira termina vale; noutra sala ao mesmo tempo também.
    expect(schedule.create(caio, { room: ROOM, title: "Logo depois", startsAt: BASE + 40 * MIN, minutes: 15, guests: [] }, BASE)).toMatchObject({ result: "created" });
    expect(schedule.create(caio, { room: "sala-2", title: "Paralela", startsAt: BASE + 10 * MIN, minutes: 30, guests: [] }, BASE)).toMatchObject({ result: "created" });

    // Convidado inexistente e o próprio host foram ignorados; duplicados foram removidos.
    const viewAna = schedule.viewFor(ana, BASE);
    expect(viewAna.mine).toEqual([
      {
        id: 1,
        room: ROOM,
        title: "Sprint",
        startsAt: BASE + 10 * MIN,
        minutes: 30,
        host: { id: ana, name: "Ana" },
        guests: [{ id: bia, name: "Bia", declined: false }],
      },
    ]);
  });

  it("recusa passado, longe demais e acima do limite por pessoa", () => {
    const { schedule, addUser } = setup();
    const ana = addUser("Ana");

    expect(schedule.create(ana, { room: ROOM, title: "Passada", startsAt: BASE - 1, minutes: 30, guests: [] }, BASE)).toEqual({ result: "past" });
    expect(schedule.create(ana, { room: ROOM, title: "Agora exato", startsAt: BASE, minutes: 30, guests: [] }, BASE)).toEqual({ result: "past" });
    expect(schedule.create(ana, { room: ROOM, title: "Longe", startsAt: BASE + SCHEDULE_AHEAD_MS + 1, minutes: 30, guests: [] }, BASE)).toEqual({ result: "tooFar" });
    expect(schedule.create(ana, { room: ROOM, title: "No limite", startsAt: BASE + SCHEDULE_AHEAD_MS, minutes: 15, guests: [] }, BASE)).toMatchObject({ result: "created" });

    for (let i = 1; i < SCHEDULE_MINE_MAX; i++) {
      expect(schedule.create(ana, { room: ROOM, title: `R${i}`, startsAt: BASE + i * 30 * MIN, minutes: 15, guests: [] }, BASE)).toMatchObject({ result: "created" });
    }
    expect(schedule.create(ana, { room: ROOM, title: "Demais", startsAt: BASE + 30 * 30 * MIN, minutes: 15, guests: [] }, BASE)).toEqual({ result: "tooMany" });
  });

  it("viewFor esconde assunto e nomes de quem não foi convidado; admin recebe só o id opcional no BusySlot", () => {
    const { schedule, addUser } = setup();
    const ana = addUser("Ana");
    const bia = addUser("Bia");
    const caio = addUser("Caio");

    schedule.create(ana, { room: ROOM, title: "Segredo", startsAt: BASE + 10 * MIN, minutes: 30, guests: [bia] }, BASE);

    const viewBia = schedule.viewFor(bia, BASE);
    expect(viewBia.mine).toHaveLength(1);
    expect(viewBia.mine[0]!.title).toBe("Segredo");
    expect(viewBia.busy).toEqual([]);

    const viewCaio = schedule.viewFor(caio, BASE);
    expect(viewCaio.mine).toEqual([]);
    expect(viewCaio.busy).toEqual([{ room: ROOM, startsAt: BASE + 10 * MIN, minutes: 30 }]);
    expect("id" in viewCaio.busy[0]!).toBe(false);

    const viewAdmin = schedule.viewFor(caio, BASE, true);
    expect(viewAdmin.mine).toEqual([]);
    expect(viewAdmin.busy).toEqual([{ id: 1, room: ROOM, startsAt: BASE + 10 * MIN, minutes: 30 }]);

    // Depois do fim, a reunião some da lista.
    expect(schedule.viewFor(ana, BASE + 40 * MIN)).toEqual({ mine: [], busy: [] });
  });

  it("due dispara soon e now uma vez só, inclusive após reabrir o banco", () => {
    const dir = mkdtempSync(join(tmpdir(), "wf-schedule-"));
    tempDirs.push(dir);
    const dbFile = join(dir, "test.db");

    const { db, schedule, addUser } = setup(dbFile);
    const ana = addUser("Ana");
    const bia = addUser("Bia");
    const start = BASE + 10 * MIN;
    schedule.create(ana, { room: ROOM, title: "Daily", startsAt: start, minutes: 30, guests: [bia] }, BASE);

    expect(schedule.due(start - SCHEDULE_REMIND_MS - 1)).toEqual([]);
    expect(schedule.due(start - SCHEDULE_REMIND_MS)).toMatchObject([{ kind: "soon", meeting: { id: 1, title: "Daily" } }]);
    expect(schedule.due(start - SCHEDULE_REMIND_MS + 1000)).toEqual([]);

    // Reabre o banco entre o lembrete e o início: nem repete soon nem perde now.
    db.close();
    openDbs.pop();
    const reopened = openDb(dbFile);
    openDbs.push(reopened);
    const schedule2 = new Schedule(reopened);

    expect(schedule2.due(start - 1)).toEqual([]);
    expect(schedule2.due(start)).toMatchObject([{ kind: "now", meeting: { id: 1, title: "Daily" } }]);
    expect(schedule2.due(start + 1000)).toEqual([]);

    // Reabre de novo durante a reunião: não repete now; ongoingFor ainda devolve para quem conecta no meio.
    reopened.close();
    openDbs.pop();
    const reopened2 = openDb(dbFile);
    openDbs.push(reopened2);
    const schedule3 = new Schedule(reopened2);

    expect(schedule3.due(start + 5 * MIN)).toEqual([]);
    expect(schedule3.ongoingFor(bia, start + 5 * MIN)).toMatchObject([{ id: 1, title: "Daily" }]);
  });

  it("servidor que volta no meio da reunião manda só now; depois do fim, nada; marcada para <5 min manda soon só uma vez", () => {
    const { schedule, addUser } = setup();
    const ana = addUser("Ana");

    // Reunião 1: servidor só acorda no meio dela -> só "now", nunca "soon".
    const start1 = BASE + 10 * MIN;
    schedule.create(ana, { room: ROOM, title: "No meio", startsAt: start1, minutes: 30, guests: [] }, BASE);
    expect(schedule.due(start1 + 10 * MIN)).toMatchObject([{ kind: "now", meeting: { title: "No meio" } }]);
    expect(schedule.due(start1 + 11 * MIN)).toEqual([]);

    // Reunião 2: servidor só acorda depois do fim -> nada.
    const start2 = BASE + 60 * MIN;
    schedule.create(ana, { room: ROOM, title: "Já acabou", startsAt: start2, minutes: 15, guests: [] }, BASE);
    expect(schedule.due(start2 + 15 * MIN)).toEqual([]);

    // Reunião 3: marcada para daqui a 2 minutos -> soon uma vez só, depois now uma vez só.
    const now3 = BASE + 100 * MIN;
    const start3 = now3 + 2 * MIN;
    schedule.create(ana, { room: ROOM, title: "Em 2 min", startsAt: start3, minutes: 15, guests: [] }, now3);
    expect(schedule.due(now3)).toMatchObject([{ kind: "soon", meeting: { title: "Em 2 min" } }]);
    expect(schedule.due(now3 + 30_000)).toEqual([]);
    expect(schedule.due(start3)).toMatchObject([{ kind: "now", meeting: { title: "Em 2 min" } }]);
    expect(schedule.due(start3 + 1000)).toEqual([]);
  });

  it("a reunião que acabou sai do banco, e o número dela não volta em outra", () => {
    const { db, schedule, addUser } = setup();
    const ana = addUser("Ana");
    const bia = addUser("Bia");
    const start = BASE + 10 * MIN;
    schedule.create(ana, { room: ROOM, title: "Uma", startsAt: start, minutes: 15, guests: [bia] }, BASE);
    schedule.due(start + 14 * MIN);
    expect(schedule.get(1)).not.toBeNull();
    schedule.due(start + 15 * MIN);
    expect(schedule.get(1)).toBeNull();
    expect(db.prepare("select count(*) as n from scheduled_guests").get()).toEqual({ n: 0 });
    const later = start + 20 * MIN;
    expect(schedule.create(ana, { room: ROOM, title: "Duas", startsAt: later + MIN, minutes: 15, guests: [] }, later)).toEqual({ result: "created", id: 2 });
  });

  it("cancel, decline e current respeitam permissões, janela de 5 min e contas desativadas", () => {
    const { schedule, addUser, disable } = setup();
    const ana = addUser("Ana");
    const bia = addUser("Bia");
    const caio = addUser("Caio");

    const start = BASE + 10 * MIN;
    schedule.create(ana, { room: ROOM, title: "Planejamento", startsAt: start, minutes: 30, guests: [bia] }, BASE);

    // Só convidados podem recusar, e apenas uma vez.
    expect(schedule.decline(ana, 1)).toBe(false);
    expect(schedule.decline(caio, 1)).toBe(false);
    expect(schedule.decline(bia, 1)).toBe(true);
    expect(schedule.decline(bia, 1)).toBe(false);
    expect(schedule.viewFor(ana, BASE).mine[0]!.guests).toEqual([{ id: bia, name: "Bia", declined: true }]);
    // Quem recusou não aparece em ongoingFor.
    expect(schedule.ongoingFor(bia, start)).toEqual([]);
    expect(schedule.ongoingFor(ana, start)).toMatchObject([{ id: 1 }]);

    // current: de 5 min antes até o fim.
    expect(schedule.current(ROOM, start - SCHEDULE_REMIND_MS - 1)).toBeNull();
    expect(schedule.current(ROOM, start - SCHEDULE_REMIND_MS)).toMatchObject({ id: 1 });
    expect(schedule.current(ROOM, start + 30 * MIN - 1)).toMatchObject({ id: 1 });
    expect(schedule.current(ROOM, start + 30 * MIN)).toBeNull();

    // Quem não marcou e não é admin não cancela; admin cancela.
    expect(schedule.cancel(caio, 1, false)).toBeNull();
    expect(schedule.cancel(caio, 1, true)).toMatchObject({ id: 1, title: "Planejamento" });
    expect(schedule.cancel(ana, 1, false)).toBeNull();

    // Reuniões coladas na mesma sala: current devolve a que está acontecendo até acabar, depois a próxima.
    const slotA = BASE + 120 * MIN;
    const slotB = BASE + 150 * MIN;
    const resA = schedule.create(ana, { room: ROOM, title: "A", startsAt: slotA, minutes: 30, guests: [] }, BASE);
    const resB = schedule.create(ana, { room: ROOM, title: "B", startsAt: slotB, minutes: 30, guests: [] }, BASE);
    expect(resA.result).toBe("created");
    expect(resB.result).toBe("created");
    expect(schedule.current(ROOM, slotB - 3 * MIN)?.title).toBe("A");
    expect(schedule.current(ROOM, slotB)?.title).toBe("B");
    if (resA.result === "created") schedule.cancel(ana, resA.id, false);
    if (resB.result === "created") schedule.cancel(ana, resB.id, false);

    // Convidado desativado some das leituras; host desativado cancela com aviso cancelled (uma vez só), não bloqueia sala e não avisa reunião já encerrada.
    const start2 = BASE + 60 * MIN;
    const created2 = schedule.create(ana, { room: ROOM, title: "Com todos", startsAt: start2, minutes: 30, guests: [bia, caio] }, BASE);
    expect(created2.result).toBe("created");
    const id2 = created2.result === "created" ? created2.id : -1;
    const createdEnded = schedule.create(ana, { room: ROOM, title: "Antiga", startsAt: BASE + 1 * MIN, minutes: 15, guests: [bia] }, BASE);
    expect(createdEnded.result).toBe("created");

    disable(caio);
    expect(schedule.viewFor(ana, BASE).mine.find((m) => m.id === id2)?.guests).toEqual([{ id: bia, name: "Bia", declined: false }]);
    expect(schedule.current(ROOM, start2)?.guests).toEqual([{ id: bia, name: "Bia", declined: false }]);

    disable(ana);
    const afterFirstEnded = BASE + 20 * MIN;
    expect(schedule.viewFor(bia, afterFirstEnded)).toEqual({ mine: [], busy: [] });
    expect(schedule.current(ROOM, start2)).toBeNull();
    // Sala não fica bloqueada por reunião de conta desativada mesmo antes do due rodar.
    expect(schedule.create(bia, { room: ROOM, title: "Nova", startsAt: start2, minutes: 30, guests: [] }, afterFirstEnded)).toMatchObject({ result: "created" });
    expect(schedule.due(afterFirstEnded)).toEqual([
      {
        kind: "cancelled",
        meeting: {
          id: id2,
          room: ROOM,
          title: "Com todos",
          startsAt: start2,
          minutes: 30,
          host: { id: ana, name: "Ana" },
          guests: [{ id: bia, name: "Bia", declined: false }],
        },
      },
    ]);
    // Nunca repete cancelled.
    expect(schedule.due(afterFirstEnded + 1000)).toEqual([]);
  });
});
