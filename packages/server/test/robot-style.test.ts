import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROBOT_COLORS, type DeskInfo } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { createAccountServices, disableUser } from "../src/accounts/index.js";
import { openDb } from "../src/db.js";
import { World } from "../src/realtime/world.js";
import { clientSocket, startLiveServer, type LiveServer } from "./helpers/live.js";
import { JSON_HEADERS, createUser, officeMap, setupApi } from "./helpers/setup.js";

const servers: LiveServer[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("RobotStyleStore e World (#75)", () => {
  it("guarda o estilo de cada conta; valor inválido volta null e fica fora do all(); conta desativada continua no all()", async () => {
    const db = openDb(":memory:");
    const accounts = createAccountServices(db, Date.now);
    const ana = await createUser(accounts, "ana");
    const bia = await createUser(accounts, "bia");
    const style = { v: 1, color: "red", accessory: "hat" } as const;
    expect(accounts.robotStyles.get(ana.id)).toBeNull();
    accounts.robotStyles.set(ana.id, style);
    expect(accounts.robotStyles.get(ana.id)).toEqual(style);
    db.prepare("update users set robot_style = ? where id = ?").run('{"v":1,"color":"gold","accessory":"cape"}', bia.id);
    expect(accounts.robotStyles.get(bia.id)).toBeNull();
    expect(accounts.robotStyles.all()).toEqual(new Map([[ana.id, style]]));
    // Banir, reiniciar o servidor e desbanir não pode perder o estilo: o World nasce do all() e o desbanir não o avisa.
    disableUser(accounts, ana.id);
    expect(accounts.robotStyles.all()).toEqual(new Map([[ana.id, style]]));
    db.close();
  });

  it("a mesa leva o robotStyle do dono e ele segue a pessoa se trocar de mesa", () => {
    const style = { v: 1, color: "teal", accessory: "glasses" } as const;
    const world = new World(officeMap(), new Map([["mesa-1", { id: 1, name: "ana" }]]), new Set(), new Map(), new Map([[1, style]]));
    expect(world.desks()[0]).toMatchObject({ id: "mesa-1", ownerId: 1, robotStyle: style });
    expect(world.desks()[1]!.robotStyle).toBeUndefined();
    const other = { v: 1, color: "purple", accessory: "crown" } as const;
    expect(world.setRobotStyle(1, other)).toEqual([expect.objectContaining({ id: "mesa-1", robotStyle: other })]);
    expect(world.setRobotStyle(2, other)).toEqual([]);
    world.setDesk({ id: 2, name: "bia" }, "mesa-2");
    expect(world.desks()[1]!.robotStyle).toEqual(other);
  });
});

describe("PUT /api/me/robot-style (#75)", () => {
  const style = { v: 1, color: "red", accessory: "hat" } as const;

  async function anaApi() {
    const env = await setupApi();
    const user = await createUser(env.accounts, "ana");
    const cookie = `wf_session=${env.accounts.sessions.create(user.id)}`;
    const put = (payload: unknown, headers: Record<string, string> = { ...JSON_HEADERS, cookie }) =>
      env.app.inject({ method: "PUT", url: "/api/me/robot-style", headers, payload: payload as object });
    return { ...env, user, put };
  }

  it("estilo válido: grava, avisa uma vez e responde 204; o mesmo de novo responde 204 sem avisar", async () => {
    const { put, accounts, user, robotStyleChanges } = await anaApi();
    expect((await put(style)).statusCode).toBe(204);
    expect(accounts.robotStyles.get(user.id)).toEqual(style);
    expect((await put({ accessory: "hat", color: "red", v: 1 })).statusCode).toBe(204);
    expect(robotStyleChanges).toEqual([{ userId: user.id, style }]);
  });

  it("sem sessão dá 401; estilo inválido dá 400 bad-robot-style e nada é gravado", async () => {
    const { put, accounts, user, robotStyleChanges } = await anaApi();
    expect((await put(style, JSON_HEADERS)).statusCode).toBe(401);
    for (const bad of [{ ...style, color: "gold" }, { ...style, accessory: "cape" }, { ...style, v: 2 }, {}]) {
      const response = await put(bad);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: "bad-robot-style" });
    }
    expect(accounts.robotStyles.get(user.id)).toBeNull();
    expect(robotStyleChanges).toHaveLength(0);
  });

  it("o 31º PUT no minuto dá 429 robot-style-rate", async () => {
    const { put } = await anaApi();
    for (let i = 0; i < 30; i++) {
      expect((await put({ v: 1, color: ROBOT_COLORS[i % ROBOT_COLORS.length], accessory: "hat" })).statusCode).toBe(204);
    }
    const blocked = await put({ v: 1, color: "pink", accessory: "crown" });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ code: "robot-style-rate" });
  });

  it("PUT válido envia deskUpdated com robotStyle para todos no escritório", async () => {
    const server = await startLiveServer();
    servers.push(server);
    const ana = await createUser(server.accounts, "ana");
    const bia = await createUser(server.accounts, "bia");
    const anaSession = server.accounts.sessions.create(ana.id);
    const biaSession = server.accounts.sessions.create(bia.id);
    const anaSocket = clientSocket(server, anaSession);
    const biaSocket = clientSocket(server, biaSession);
    await anaSocket.waitFor((m) => m.type === "welcome", "welcome ana");
    await biaSocket.waitFor((m) => m.type === "welcome", "welcome bia");

    const response = await server.app.inject({
      method: "PUT",
      url: "/api/me/robot-style",
      headers: { ...JSON_HEADERS, cookie: `wf_session=${anaSession}` },
      payload: style,
    });
    expect(response.statusCode).toBe(204);

    const forAna = await anaSocket.waitFor(
      (m) => m.type === "deskUpdated" && (m.desk as DeskInfo).ownerId === ana.id && (m.desk as DeskInfo).robotStyle !== undefined,
      "deskUpdated ana",
    );
    const forBia = await biaSocket.waitFor(
      (m) => m.type === "deskUpdated" && (m.desk as DeskInfo).ownerId === ana.id && (m.desk as DeskInfo).robotStyle !== undefined,
      "deskUpdated bia",
    );
    expect((forAna.desk as DeskInfo).robotStyle).toEqual(style);
    expect((forBia.desk as DeskInfo).robotStyle).toEqual(style);
    anaSocket.ws.close();
    biaSocket.ws.close();
  });

  it("reiniciar o servidor com o mesmo banco mantém o estilo do robô no welcome", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wf-robot-style-db-"));
    dirs.push(dir);
    const dbFile = join(dir, "workforces.db");

    const first = await startLiveServer({ dbFile });
    servers.push(first);
    const ana = await createUser(first.accounts, "ana");
    const anaSession = first.accounts.sessions.create(ana.id);
    const anaSocket = clientSocket(first, anaSession);
    await anaSocket.waitFor((m) => m.type === "welcome", "welcome antes de reiniciar");
    const put = await first.app.inject({
      method: "PUT",
      url: "/api/me/robot-style",
      headers: { ...JSON_HEADERS, cookie: `wf_session=${anaSession}` },
      payload: { v: 1, color: "purple", accessory: "crown" },
    });
    expect(put.statusCode).toBe(204);
    anaSocket.ws.close();
    await first.app.close();
    servers.pop();

    const second = await startLiveServer({ dbFile });
    servers.push(second);
    const bia = await createUser(second.accounts, "bia");
    const biaSocket = clientSocket(second, second.accounts.sessions.create(bia.id));
    const welcome = await biaSocket.waitFor((m) => m.type === "welcome", "welcome depois de reiniciar");
    const anaDesk = (welcome.desks as DeskInfo[]).find((desk) => desk.ownerId === ana.id);
    expect(anaDesk?.robotStyle).toEqual({ v: 1, color: "purple", accessory: "crown" });
    biaSocket.ws.close();
  });
});
