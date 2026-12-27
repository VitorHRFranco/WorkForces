import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FEATURE_DECOR, MAX_DECOR, loosePieces, type DecorPiece } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { openDb } from "../src/db.js";
import { configFromServerJson, loadServerJson } from "../src/dedicated-config.js";
import { Decor } from "../src/realtime/decor.js";
import { clientSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { REPO_MAP, createUser, officeMap } from "./helpers/setup.js";

const map = officeMap();
/** Onde as regras deixam, no meio do corredor do mapa de sempre. */
const BIN: DecorPiece = { sprite: "bin", x: 440, y: 288 };
const SOFA: DecorPiece = { sprite: "sofa-blue", x: 440, y: 288 };
const ON_SPAWN: DecorPiece = { sprite: "sofa", ...map.spawn };

const servers: LiveServer[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tempDb(): string {
  const dir = mkdtempSync(join(tmpdir(), "wf-decor-"));
  dirs.push(dir);
  return join(dir, "workforces.db");
}

describe("a decoração guardada (#127)", () => {
  const logs: string[] = [];
  const open = (db = openDb(":memory:"), name = "office.tmj") => new Decor(db, name, map, () => 5, (message) => logs.push(message));

  it("começa como veio na planta; quem tem a vez salva, e o número sobe", () => {
    const decor = open();
    expect(decor.state()).toEqual({ rev: 0, pieces: null });
    expect(decor.save(1, 0, [BIN])).toBe("turn"); // sem abrir antes
    expect(decor.open(1, false)).toBe(1);
    expect(decor.save(1, 0, [BIN])).toBe("saved");
    expect(decor.state()).toEqual({ rev: 1, pieces: [BIN] });
    expect(decor.save(1, 1, [])).toBe("turn"); // salvar devolve a vez
  });

  it("uma pessoa por vez: a outra fica sabendo quem é, ou assume", () => {
    const decor = open();
    decor.open(1, false);
    expect(decor.open(2, false)).toBe(1);
    expect(decor.save(2, 0, [BIN])).toBe("turn");
    expect(decor.open(2, true)).toBe(2);
    expect(decor.save(1, 0, [BIN])).toBe("turn");
    expect(decor.release(1)).toBe(false);
    expect(decor.release(2)).toBe(true);
    expect(decor.open(1, false)).toBe(1);
  });

  it("quem começou de uma decoração que já mudou não apaga a nova", () => {
    const decor = open();
    decor.open(1, false);
    decor.save(1, 0, [BIN]);
    decor.open(2, false);
    expect(decor.save(2, 0, [])).toBe("rev");
    expect(decor.state().pieces).toEqual([BIN]);
  });

  it("uma lista feita à mão não entra, e a de antes continua", () => {
    const decor = open();
    decor.open(1, false);
    const bad: unknown[] = [
      [{ ...BIN, sprite: "nao-existe" }],
      [{ ...BIN, sprite: "desk-wood" }],
      [{ ...BIN, x: 440.5 }],
      [{ ...BIN, x: -500 }],
      [BIN, BIN],
      [ON_SPAWN],
      Array.from({ length: MAX_DECOR + 1 }, () => BIN),
      "peças",
    ];
    for (const pieces of bad) expect(decor.save(1, 0, pieces), JSON.stringify(pieces).slice(0, 80)).toBe("invalid");
    expect(decor.state()).toEqual({ rev: 0, pieces: null });
    expect(decor.save(1, 0, [BIN])).toBe("saved"); // a vez continua com a pessoa
  });

  it("cada mapa guarda a sua; voltar ao original não volta o número", () => {
    const db = openDb(":memory:");
    const office = open(db);
    office.open(1, false);
    office.save(1, 0, [BIN]);
    const other = open(db, "outro.tmj");
    expect(other.state()).toEqual({ rev: 0, pieces: null });
    other.open(1, false);
    other.save(1, 0, [SOFA]);
    expect(open(db).state()).toEqual({ rev: 1, pieces: [BIN] });

    office.open(1, false);
    expect(office.save(1, 1, null)).toBe("saved");
    expect(open(db).state()).toEqual({ rev: 2, pieces: null });
    expect(open(db, "outro.tmj").state()).toEqual({ rev: 1, pieces: [SOFA] });
  });

  it("ao abrir, uma peça que não cabe mais sai sozinha, com uma linha no registro; dados estragados voltam ao original", () => {
    const db = openDb(":memory:");
    const put = (data: string) => db.prepare("insert or replace into decor (map, data, rev, updated_at) values ('office.tmj', ?, 4, 0)").run(data);
    put(JSON.stringify([BIN, ON_SPAWN, { sprite: "peca-que-saiu", x: 10, y: 10 }, "?"]));
    logs.length = 0;
    expect(open(db).state()).toEqual({ rev: 4, pieces: [BIN] });
    expect(logs).toEqual(["decoration: 3 pieces no longer fit and were left out"]);
    put("{");
    expect(open(db).state()).toEqual({ rev: 4, pieces: null });
    put("null");
    expect(open(db).state()).toEqual({ rev: 4, pieces: null });
  });
});

describe("decorar no servidor em tempo real (#127)", () => {
  const of = (socket: TestSocket, type: string) => socket.messages.filter((message) => message.type === type);
  async function next(socket: TestSocket, type: string, act: () => void) {
    const before = of(socket, type).length;
    act();
    await socket.waitFor(() => of(socket, type).length > before, type);
    return of(socket, type).at(-1)!;
  }
  const settle = (socket: TestSocket) => next(socket, "chat", () => socket.send({ type: "chat", text: "ok" }));

  async function office(dbFile?: string) {
    const clock = { now: 1_800_000_000_000 };
    const server = await startLiveServer({ dbFile, now: () => clock.now, config: { admins: new Set(["ana"]), mapFile: REPO_MAP } });
    servers.push(server);
    const enter = async (name: string) => {
      const user = server.accounts.users.byNameIncludingDisabled(name) ?? (await createUser(server.accounts, name));
      const sessionId = server.accounts.sessions.create(user.id);
      const connect = async () => {
        const socket = clientSocket(server, sessionId);
        await socket.waitFor((message) => message.type === "welcome", "welcome");
        return socket;
      };
      return { id: user.id, connect, socket: await connect() };
    };
    return { server, enter, clock };
  }

  it("quem salva muda o escritório de todos; quem entra depois já recebe; e fica depois de reiniciar", async () => {
    const dbFile = tempDb();
    const first = await office(dbFile);
    const ana = await first.enter("ana");
    const bia = await first.enter("bia");
    expect(ana.socket.messages[0]!.features).toContain(FEATURE_DECOR);
    expect(ana.socket.messages[0]!.decor).toEqual({ rev: 0, pieces: null });

    expect(await next(ana.socket, "decorTurn", () => ana.socket.send({ type: "decorOpen" }))).toEqual({ type: "decorTurn", by: { id: ana.id, name: "ana" } });
    const pieces = [...loosePieces(map), BIN];
    const seen = await next(bia.socket, "decorUpdated", () => ana.socket.send({ type: "decorSave", rev: 0, pieces }));
    expect(seen).toEqual({ type: "decorUpdated", rev: 1, pieces, by: { id: ana.id, name: "ana" } });
    await ana.socket.waitFor(() => of(ana.socket, "decorUpdated").length === 1, "decorUpdated");
    const caio = await first.enter("caio");
    expect(caio.socket.messages[0]!.decor).toEqual({ rev: 1, pieces });

    await servers.pop()!.app.close();
    const again = await office(dbFile);
    expect((await again.enter("bia")).socket.messages[0]!.decor).toEqual({ rev: 1, pieces });
  });

  it("no WorkForces Server, o dono do server.json decora, e fica depois de reiniciar", async () => {
    const dbFile = tempDb();
    const dir = join(dbFile, "..");
    writeFileSync(join(dir, "server.json"), JSON.stringify({ name: null, port: 4600, officePassword: null, admins: ["Ana"], dataDir: "data", plan: "compact", look: "studio", floor: null }));
    const start = async () => {
      const loaded = loadServerJson(dir);
      if (!loaded.ok) throw new Error(loaded.error);
      const { admins, mapFile, floor } = configFromServerJson(dir, loaded.json);
      const server = await startLiveServer({ dbFile, config: { admins, mapFile, floor } });
      servers.push(server);
      const user = server.accounts.users.byNameIncludingDisabled("ana") ?? (await createUser(server.accounts, "ana"));
      const socket = clientSocket(server, server.accounts.sessions.create(user.id));
      return { socket, welcome: await socket.waitFor((message) => message.type === "welcome", "welcome") };
    };
    const { socket, welcome } = await start();
    expect(welcome.decor).toEqual({ rev: 0, pieces: null });
    socket.send({ type: "decorOpen" });
    expect(await next(socket, "decorUpdated", () => socket.send({ type: "decorSave", rev: 0, pieces: [] }))).toMatchObject({ rev: 1, pieces: [] });
    await servers.pop()!.app.close();
    expect((await start()).welcome.decor).toEqual({ rev: 1, pieces: [] });
  });

  it("só o dono e os admins: quem não é não abre nem salva", async () => {
    const { server, enter } = await office();
    const ana = await enter("ana");
    const bia = await enter("bia");
    bia.socket.send({ type: "decorOpen" });
    bia.socket.send({ type: "decorOpen", take: true });
    expect(await next(bia.socket, "decorRefused", () => bia.socket.send({ type: "decorSave", rev: 0, pieces: [] }))).toEqual({ type: "decorRefused", reason: "turn" });
    expect(of(bia.socket, "decorTurn")).toEqual([]);

    server.admin.setAdmin(bia.id, true);
    expect(await next(bia.socket, "decorTurn", () => bia.socket.send({ type: "decorOpen" }))).toEqual({ type: "decorTurn", by: { id: bia.id, name: "bia" } });
    // Com a vez de bia, ana fica sabendo quem é; ao assumir, bia também.
    expect(await next(ana.socket, "decorTurn", () => ana.socket.send({ type: "decorOpen" }))).toEqual({ type: "decorTurn", by: { id: bia.id, name: "bia" } });
    const lost = await next(bia.socket, "decorTurn", () => ana.socket.send({ type: "decorOpen", take: true }));
    expect(lost).toEqual({ type: "decorTurn", by: { id: ana.id, name: "ana" } });
    expect(await next(bia.socket, "decorRefused", () => bia.socket.send({ type: "decorSave", rev: 0, pieces: [] }))).toEqual({ type: "decorRefused", reason: "turn" });
  });

  it("perder o cargo, sair ou fechar libera a vez", async () => {
    const { server, enter, clock } = await office();
    const ana = await enter("ana");
    const bia = await enter("bia");
    server.admin.setAdmin(bia.id, true);
    const holder = async () => (await next(ana.socket, "decorTurn", () => ana.socket.send({ type: "decorOpen" }))).by;
    const free = async () => {
      clock.now += 1000; // a cota de pedidos
      expect(await holder()).toEqual({ id: ana.id, name: "ana" });
      ana.socket.send({ type: "decorClose" });
      await settle(ana.socket);
    };
    const take = () => next(bia.socket, "decorTurn", () => bia.socket.send({ type: "decorOpen" }));

    await take();
    bia.socket.send({ type: "decorClose" });
    await settle(bia.socket);
    await free();

    await take();
    expect(await next(bia.socket, "decorTurn", () => server.admin.setAdmin(bia.id, false))).toEqual({ type: "decorTurn", by: null });
    await free();

    server.admin.setAdmin(bia.id, true);
    await take();
    // Outra aba no lugar: a vez cai com a antiga, e a nova pede de novo.
    const again = await bia.connect();
    await free();
    await next(again, "decorTurn", () => again.send({ type: "decorOpen" }));
    const left = of(ana.socket, "playerLeft").length;
    again.ws.close();
    await ana.socket.waitFor(() => of(ana.socket, "playerLeft").length > left, "playerLeft");
    await free();
  });

  it("fechar vale mesmo com a cota de pedidos gasta: a vez não fica presa", async () => {
    const { server, enter } = await office();
    const ana = await enter("ana");
    const bia = await enter("bia");
    server.admin.setAdmin(bia.id, true);
    for (let i = 0; i < 8; i++) ana.socket.send({ type: "decorOpen" });
    ana.socket.send({ type: "decorClose" });
    await settle(ana.socket);
    expect((await next(bia.socket, "decorTurn", () => bia.socket.send({ type: "decorOpen" }))).by).toEqual({ id: bia.id, name: "bia" });
  });

  it("uma lista que não vale e um número antigo são recusados sem derrubar", async () => {
    const { enter } = await office();
    const ana = await enter("ana");
    await next(ana.socket, "decorTurn", () => ana.socket.send({ type: "decorOpen" }));
    const refused = (message: object) => next(ana.socket, "decorRefused", () => ana.socket.send(message));
    expect(await refused({ type: "decorSave", rev: 0, pieces: [ON_SPAWN] })).toEqual({ type: "decorRefused", reason: "invalid" });
    expect(await refused({ type: "decorSave", rev: 0, pieces: [{ ...BIN, sprite: "peca-de-uma-versao-nova" }] })).toEqual({ type: "decorRefused", reason: "invalid" });
    expect(await refused({ type: "decorSave", rev: 7, pieces: [BIN] })).toEqual({ type: "decorRefused", reason: "rev" });
    await next(ana.socket, "decorUpdated", () => ana.socket.send({ type: "decorSave", rev: 0, pieces: [BIN] }));
  });
});
