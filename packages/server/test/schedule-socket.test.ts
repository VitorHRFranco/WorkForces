import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLOSE_CODES, FEATURE_SCHEDULE, SCHEDULE_REMIND_MS, type BusySlot, type ScheduledMeeting } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { clientSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { REPO_MAP, createUser } from "./helpers/setup.js";

const ROOM = "reuniao";
const INSIDE = { x: 900, y: 260, dir: "down", moving: false } as const;
const OUTSIDE = { x: 992, y: 400, dir: "down", moving: false } as const;
const MIN = 60_000;
const BASE = 1_800_000_000_000;

const servers: LiveServer[] = [];
const tempDirs: string[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const of = (socket: TestSocket, type: string) => socket.messages.filter((m) => m.type === type);
async function next(socket: TestSocket, type: string, act: () => void) {
  const before = of(socket, type).length;
  act();
  await socket.waitFor(() => of(socket, type).length > before, type);
  return of(socket, type).at(-1)!;
}
const settle = (socket: TestSocket) => next(socket, "chat", () => socket.send({ type: "chat", text: "ok" }));

async function office(options: { dbFile?: string; clock?: { now: number }; admins?: string[]; mapFile?: string } = {}) {
  const clock = options.clock ?? { now: BASE };
  const server = await startLiveServer({
    dbFile: options.dbFile,
    now: () => clock.now,
    typingSweepMs: 20,
    config: {
      ...(options.admins ? { admins: new Set(options.admins) } : {}),
      ...(options.mapFile ? { mapFile: options.mapFile } : {}),
    },
  });
  servers.push(server);
  const joinExisting = async (name: string) => {
    const existing = server.accounts.users.byNameIncludingDisabled(name);
    const user = existing ?? (await createUser(server.accounts, name));
    const sessionId = server.accounts.sessions.create(user.id);
    const enter = async () => {
      const socket = clientSocket(server, sessionId);
      await socket.waitFor((m) => m.type === "welcome", "welcome");
      await socket.waitFor((m) => m.type === "scheduleList", "scheduleList inicial");
      return socket;
    };
    return { id: user.id, enter, socket: await enter() };
  };
  return { clock, server, joinExisting };
}

describe("reunião marcada no servidor em tempo real (#124)", () => {
  it("anuncia FEATURE_SCHEDULE, envia people só no scheduleOpen e esconde assunto/nomes de quem não foi convidado", async () => {
    const { server, joinExisting } = await office({ admins: ["dono"] });
    const ana = await joinExisting("ana");
    const bia = await joinExisting("bia");
    const caio = await joinExisting("caio");
    const dono = await joinExisting("dono");
    const inativo = await createUser(server.accounts, "inativo");
    server.accounts.users.disable(inativo.id);

    expect(ana.socket.messages[0]!.features).toContain(FEATURE_SCHEDULE);
    // Lista inicial ao conectar não traz people.
    expect(of(ana.socket, "scheduleList")[0]).not.toHaveProperty("people");

    // scheduleOpen traz people só com contas ativas (id e name).
    const opened = await next(ana.socket, "scheduleList", () => ana.socket.send({ type: "scheduleOpen" }));
    expect(opened.people).toEqual([
      { id: ana.id, name: "ana" },
      { id: bia.id, name: "bia" },
      { id: caio.id, name: "caio" },
      { id: dono.id, name: "dono" },
    ]);

    // ana marca com bia (e um convidado inexistente 9999 que é ignorado).
    const start = BASE + 10 * MIN;
    const res = await next(ana.socket, "scheduleResult", () =>
      ana.socket.send({ type: "scheduleCreate", room: ROOM, title: "Segredo", startsAt: start, minutes: 30, guests: [bia.id, 9999] }),
    );
    expect(res).toEqual({ type: "scheduleResult", result: "created" });

    // Todos conectados afetados recebem a lista atualizada sem people.
    for (const person of [ana, bia, caio, dono]) {
      await person.socket.waitFor(() => of(person.socket, "scheduleList").length >= (person === ana ? 3 : 2), "lista atualizada");
      expect(of(person.socket, "scheduleList").at(-1)).not.toHaveProperty("people");
    }

    const biaList = of(bia.socket, "scheduleList").at(-1)!;
    expect(biaList.mine).toMatchObject([{ room: ROOM, title: "Segredo", startsAt: start, minutes: 30, host: { id: ana.id, name: "ana" }, guests: [{ id: bia.id, name: "bia", declined: false }] }]);
    expect(biaList.busy).toEqual([]);

    const caioList = of(caio.socket, "scheduleList").at(-1)!;
    expect(caioList.mine).toEqual([]);
    expect(caioList.busy).toEqual([{ room: ROOM, startsAt: start, minutes: 30 }]);
    expect("id" in (caioList.busy as BusySlot[])[0]!).toBe(false);

    // Dono vê o id no BusySlot para poder cancelar, mas sem assunto nem nomes.
    const donoList = of(dono.socket, "scheduleList").at(-1)!;
    expect(donoList.mine).toEqual([]);
    const meetingId = (biaList.mine as ScheduledMeeting[])[0]!.id;
    expect(donoList.busy).toEqual([{ id: meetingId, room: ROOM, startsAt: start, minutes: 30 }]);

    // caio não pode cancelar; dono cancela por id e ana/bia recebem aviso cancelled.
    caio.socket.send({ type: "scheduleCancel", id: meetingId });
    await settle(caio.socket);
    expect(of(bia.socket, "scheduleAlert")).toEqual([]);

    const cancelledForBia = await next(bia.socket, "scheduleAlert", () => dono.socket.send({ type: "scheduleCancel", id: meetingId }));
    expect(cancelledForBia.by).toBe("dono");
    expect(cancelledForBia).toMatchObject({ kind: "cancelled", meeting: { id: meetingId, title: "Segredo" } });
    await ana.socket.waitFor((m) => m.type === "scheduleAlert" && m.kind === "cancelled", "ana avisada do cancelamento pelo dono");
    expect(of(caio.socket, "scheduleAlert")).toEqual([]);
    expect(of(dono.socket, "scheduleAlert")).toEqual([]);
  });

  it("soon, now, decline (só afetados recebem lista), cancelamento pelo autor e conexão durante a reunião", async () => {
    const { clock, server, joinExisting } = await office();
    const ana = await joinExisting("ana");
    const bia = await joinExisting("bia");
    const caio = await joinExisting("caio");
    const daviUser = await createUser(server.accounts, "davi");
    const daviSession = server.accounts.sessions.create(daviUser.id);

    const start = BASE + 10 * MIN;
    await next(ana.socket, "scheduleResult", () =>
      ana.socket.send({ type: "scheduleCreate", room: ROOM, title: "Daily", startsAt: start, minutes: 30, guests: [bia.id, daviUser.id] }),
    );
    await bia.socket.waitFor(() => of(bia.socket, "scheduleList").length >= 2, "bia recebe lista");
    await caio.socket.waitFor(() => of(caio.socket, "scheduleList").length >= 2, "caio recebe lista");
    const meetingId = ((of(ana.socket, "scheduleList").at(-1)!.mine) as ScheduledMeeting[])[0]!.id;

    // 5 min antes: ana e bia recebem soon (caio não).
    clock.now = start - SCHEDULE_REMIND_MS;
    await ana.socket.waitFor((m) => m.type === "scheduleAlert" && m.kind === "soon", "soon ana");
    await bia.socket.waitFor((m) => m.type === "scheduleAlert" && m.kind === "soon", "soon bia");
    await settle(caio.socket);
    expect(of(caio.socket, "scheduleAlert")).toEqual([]);

    // bia recusa: ana e bia recebem lista nova (sem people); caio não recebe lista nova.
    const caioListsBefore = of(caio.socket, "scheduleList").length;
    await next(ana.socket, "scheduleList", () => bia.socket.send({ type: "scheduleDecline", id: meetingId }));
    await settle(caio.socket);
    expect(of(caio.socket, "scheduleList").length).toBe(caioListsBefore);
    expect(of(ana.socket, "scheduleList").at(-1)).not.toHaveProperty("people");

    // Na hora: ana recebe now; bia (recusou) não recebe mais.
    clock.now = start;
    await ana.socket.waitFor((m) => m.type === "scheduleAlert" && m.kind === "now", "now ana");
    await settle(bia.socket);
    expect(of(bia.socket, "scheduleAlert").filter((m) => m.kind === "now")).toEqual([]);

    // davi conecta no meio da reunião: recebe lista e "now" só para si (ana não recebe outro "now").
    clock.now = start + 5 * MIN;
    const anaAlertsBefore = of(ana.socket, "scheduleAlert").length;
    const daviSocket = clientSocket(server, daviSession);
    await daviSocket.waitFor((m) => m.type === "scheduleAlert" && m.kind === "now", "now para davi ao entrar");
    expect(of(daviSocket, "scheduleList").length).toBeGreaterThanOrEqual(1);
    expect(of(daviSocket, "scheduleList")[0]).not.toHaveProperty("people");
    await settle(ana.socket);
    expect(of(ana.socket, "scheduleAlert").length).toBe(anaAlertsBefore);

    // ana cancela: davi recebe cancelled; bia (recusou) e ana (quem cancelou) não.
    const daviCancelled = await next(daviSocket, "scheduleAlert", () => ana.socket.send({ type: "scheduleCancel", id: meetingId }));
    expect(daviCancelled).toMatchObject({ kind: "cancelled", meeting: { id: meetingId } });
    expect(daviCancelled).not.toHaveProperty("by");
    await settle(bia.socket);
    expect(of(bia.socket, "scheduleAlert").filter((m) => m.kind === "cancelled")).toEqual([]);
    expect(of(ana.socket, "scheduleAlert").filter((m) => m.kind === "cancelled")).toEqual([]);
  });

  it("quem marcou e já espera dentro da sala tem a reunião iniciada na hora", async () => {
    const { clock, joinExisting } = await office();
    const ana = await joinExisting("ana");
    const bia = await joinExisting("bia");
    ana.socket.send({ type: "move", ...INSIDE });
    await ana.socket.waitFor((m) => m.type === "roomHistory", "roomHistory");
    await next(ana.socket, "scheduleResult", () => ana.socket.send({ type: "scheduleCreate", room: ROOM, title: "Sprint", startsAt: BASE + 10 * MIN, minutes: 30, guests: [bia.id] }));
    await settle(ana.socket);
    expect(of(ana.socket, "meetingUpdated")).toEqual([]);
    const started = await next(ana.socket, "meetingUpdated", () => (clock.now = BASE + 10 * MIN));
    expect(started.meeting).toMatchObject({ hostId: ana.id, guests: [bia.id] });
  });

  it("entrar na sala na hora inicia a reunião com convidados que não recusaram; outra reunião continua; convidado inicia com mesmos convites", async () => {
    const { clock, joinExisting } = await office();
    const ana = await joinExisting("ana");
    const bia = await joinExisting("bia");
    const caio = await joinExisting("caio");
    const davi = await joinExisting("davi");

    const start = BASE + 10 * MIN;
    await next(ana.socket, "scheduleResult", () =>
      ana.socket.send({ type: "scheduleCreate", room: ROOM, title: "Review", startsAt: start, minutes: 30, guests: [bia.id, caio.id] }),
    );
    await caio.socket.waitFor(() => of(caio.socket, "scheduleList").length >= 2, "caio lista");
    const meetingId = ((of(ana.socket, "scheduleList").at(-1)!.mine) as ScheduledMeeting[])[0]!.id;
    await next(ana.socket, "scheduleList", () => caio.socket.send({ type: "scheduleDecline", id: meetingId }));

    // 1) Se já existe outra reunião na sala, entrar na hora não a derruba.
    await next(davi.socket, "roomHistory", () => davi.socket.send({ type: "move", ...INSIDE }));
    await next(davi.socket, "meetingUpdated", () => davi.socket.send({ type: "meetingStart", room: ROOM }));
    clock.now = start;
    await next(ana.socket, "roomHistory", () => ana.socket.send({ type: "move", ...INSIDE }));
    await settle(ana.socket);
    expect(of(davi.socket, "meetingUpdated").at(-1)).toMatchObject({ meeting: { hostId: davi.id } });

    // Encerra a reunião do davi e ana sai e volta para iniciar a marcada automaticamente.
    await next(ana.socket, "meetingUpdated", () => davi.socket.send({ type: "meetingEnd", room: ROOM }));
    await next(ana.socket, "roomLeft", () => ana.socket.send({ type: "move", ...OUTSIDE }));
    await next(davi.socket, "roomLeft", () => davi.socket.send({ type: "move", ...OUTSIDE }));

    const autoStarted = await next(ana.socket, "meetingUpdated", () => ana.socket.send({ type: "move", ...INSIDE }));
    expect(autoStarted).toMatchObject({ room: ROOM, meeting: { hostId: ana.id, closed: false, guests: [bia.id] } });

    // Encerra e deixa a bia (convidada) iniciar pelo botão: ana entra nos convites, caio (recusou) não.
    await next(ana.socket, "meetingUpdated", () => ana.socket.send({ type: "meetingEnd", room: ROOM }));
    await next(ana.socket, "roomLeft", () => ana.socket.send({ type: "move", ...OUTSIDE }));
    await next(bia.socket, "roomHistory", () => bia.socket.send({ type: "move", ...INSIDE }));
    const guestStarted = await next(bia.socket, "meetingUpdated", () => bia.socket.send({ type: "meetingStart", room: ROOM }));
    expect(guestStarted).toMatchObject({ room: ROOM, meeting: { hostId: bia.id, guests: [ana.id] } });

    // Encerra e deixa davi (não convidado) iniciar: não herda os convites da reunião marcada.
    await next(bia.socket, "meetingUpdated", () => bia.socket.send({ type: "meetingEnd", room: ROOM }));
    await next(davi.socket, "roomHistory", () => davi.socket.send({ type: "move", ...INSIDE }));
    const strangerStarted = await next(davi.socket, "meetingUpdated", () => davi.socket.send({ type: "meetingStart", room: ROOM }));
    expect(strangerStarted).toMatchObject({ room: ROOM, meeting: { hostId: davi.id, guests: [] } });
  });

  it("banir quem marcou cancela com aviso; sala inexistente é recusada; mapa trocado não quebra; reinício não repete avisos; cota e zod", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wf-sched-sock-"));
    tempDirs.push(dir);
    const dbFile = join(dir, "office.db");
    const clock = { now: BASE };

    const first = await office({ dbFile, clock });
    const ana = await first.joinExisting("ana");
    const bia = await first.joinExisting("bia");
    const caio = await first.joinExisting("caio");

    // Sala inexistente no mapa atual não cria nada.
    ana.socket.send({ type: "scheduleCreate", room: "nao-existe", title: "X", startsAt: BASE + 10 * MIN, minutes: 30, guests: [] });
    await settle(ana.socket);
    expect(of(ana.socket, "scheduleResult")).toEqual([]);

    // Entrada inválida pelo zod fecha só o remetente com 4000 sem derrubar o servidor.
    caio.socket.send({ type: "scheduleCreate", room: ROOM, title: "linha1\nlinha2", startsAt: BASE + 10 * MIN, minutes: 30, guests: [] });
    expect(await caio.socket.closed).toBe(CLOSE_CODES.invalidMessage);
    await settle(ana.socket); // servidor continua firme

    // Cota de 5 mensagens por segundo: excesso é descartado sem derrubar (avança 1 s após o scheduleCreate anterior).
    clock.now += 1000;
    const listsBeforeBurst = of(ana.socket, "scheduleList").length;
    for (let i = 0; i < 8; i++) ana.socket.send({ type: "scheduleOpen" });
    await settle(ana.socket);
    expect(of(ana.socket, "scheduleList").length - listsBeforeBurst).toBe(5);
    clock.now += 1000;

    // Reunião da ana com bia e caio: banir convidado (caio) remove ele da lista da ana; banir ana cancela com aviso para bia.
    const start1 = BASE + 20 * MIN;
    await next(ana.socket, "scheduleResult", () =>
      ana.socket.send({ type: "scheduleCreate", room: ROOM, title: "Da Ana", startsAt: start1, minutes: 30, guests: [bia.id, caio.id] }),
    );
    await next(ana.socket, "scheduleList", () => first.server.admin.ban(caio.id));
    expect(((of(ana.socket, "scheduleList").at(-1)!.mine) as ScheduledMeeting[])[0]!.guests).toEqual([{ id: bia.id, name: "bia", declined: false }]);

    const banCancelled = await next(bia.socket, "scheduleAlert", () => first.server.admin.ban(ana.id));
    expect(banCancelled).toMatchObject({ kind: "cancelled", meeting: { title: "Da Ana" } });

    // Reunião da bia para testar reinício + mapa trocado (sala "reuniao" removida no segundo mapa).
    const start2 = BASE + 40 * MIN;
    await next(bia.socket, "scheduleResult", () =>
      bia.socket.send({ type: "scheduleCreate", room: ROOM, title: "Sobrevive", startsAt: start2, minutes: 30, guests: [] }),
    );
    clock.now = start2 - SCHEDULE_REMIND_MS;
    await bia.socket.waitFor((m) => m.type === "scheduleAlert" && m.kind === "soon", "soon antes do reinício");

    await first.server.app.close();
    servers.pop();

    // Troca o mapa: renomeia a sala "reuniao" para "outra-sala".
    const rawMap = readFileSync(REPO_MAP, "utf8").replaceAll('"reuniao"', '"outra-sala"');
    const swappedMap = join(dir, "swapped.tmj");
    writeFileSync(swappedMap, rawMap);
    // Copia a imagem do tileset se necessária? loadMap só verifica se existe o arquivo ao lado.
    const mapJson = JSON.parse(rawMap) as { tilesets: { image: string }[] };
    const tilesetName = mapJson.tilesets[0]!.image;
    writeFileSync(join(dir, tilesetName), readFileSync(join(REPO_MAP, "..", tilesetName)));

    // Reabre no meio da reunião com mapa trocado: não quebra, não repete soon, manda now uma vez só.
    clock.now = start2 + 5 * MIN;
    const second = await office({ dbFile, clock, mapFile: swappedMap });
    const bia2 = await second.joinExisting("bia");
    await bia2.socket.waitFor((m) => m.type === "scheduleAlert" && m.kind === "now", "now após reinício");
    await settle(bia2.socket);
    expect(of(bia2.socket, "scheduleAlert")).toHaveLength(1);
    expect(of(bia2.socket, "scheduleAlert")[0]!.kind).toBe("now");
    // Sala antiga agora não existe no mapa novo -> scheduleCreate nela é ignorado.
    bia2.socket.send({ type: "scheduleCreate", room: ROOM, title: "Velha", startsAt: clock.now + 60 * MIN, minutes: 30, guests: [] });
    await settle(bia2.socket);
    expect(of(bia2.socket, "scheduleResult")).toEqual([]);
  });
});
