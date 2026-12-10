import { afterEach, describe, expect, it } from "vitest";
import { runConsoleCommand } from "../src/dedicated-console.js";
import { bridgeSocket, clientSocket, hello, pickerSocket, startLiveServer, type LiveServer, type Message } from "./helpers/live.js";
import { JSON_HEADERS, createUser } from "./helpers/setup.js";
import { waitUntil } from "./helpers/wait.js";
import { randomUUID } from "node:crypto";
import { createServer } from "../src/server.js";
import { testConfig } from "./helpers/setup.js";

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

/** Escritório com a dona da configuração, uma admin promovida (ana) e duas pessoas comuns (bia, caio). */
async function office() {
  const server = await startLiveServer();
  servers.push(server);
  server.ctx.office.admins.add("dona");
  const make = async (name: string) => {
    const user = await createUser(server.accounts, name);
    return { user, session: server.accounts.sessions.create(user.id), token: server.accounts.tokens.create(user.id, "notebook") };
  };
  const dona = await make("dona");
  const ana = await make("ana");
  server.accounts.users.setAdmin(ana.user.id, true);
  const bia = await make("bia");
  const caio = await make("caio");
  const call = (session: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
    server.app.inject({ method, url, headers: { ...JSON_HEADERS, authorization: `Bearer ${session}` }, ...(method === "GET" ? {} : { payload: payload ?? {} }) });
  return { server, dona, ana, bia, caio, call };
}

const code = (response: { json(): unknown }) => (response.json() as { code?: string }).code;

async function online(server: LiveServer, session: string) {
  const tab = clientSocket(server, session);
  await tab.waitFor((m) => m.type === "welcome", "welcome");
  return tab;
}

describe("administração pelo app (#71)", () => {
  it("pessoa comum não usa nenhuma rota de admin: 403 not-admin", async () => {
    const { bia, caio, call } = await office();
    for (const [method, url] of [
      ["POST", `/api/admin/users/${caio.user.id}/kick`],
      ["POST", `/api/admin/users/${caio.user.id}/ban`],
      ["POST", `/api/admin/users/${caio.user.id}/unban`],
      ["PUT", `/api/admin/users/${caio.user.id}/admin`],
      ["GET", "/api/admin/banned"],
    ] as const) {
      const response = await call(bia.session, method, url, { admin: true });
      expect(response.statusCode, url).toBe(403);
      expect(code(response)).toBe("not-admin");
    }
  });

  it("expulsar: a aba fecha com 4011, a mesa fica livre, a ponte cai e o token antigo não vale; a pessoa volta com a senha e escolhe mesa", async () => {
    const { server, ana, bia, call } = await office();
    const watcher = await online(server, ana.session);
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, bia.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    const tab = await online(server, bia.session);
    const deskId = server.world.deskIdOf(bia.user.id);
    expect(deskId).not.toBeNull();

    const response = await call(ana.session, "POST", `/api/admin/users/${bia.user.id}/kick`);
    expect(response.statusCode).toBe(204);
    expect(await tab.closed).toBe(4011);
    expect(await bridge.closed).toBe(4001);
    await watcher.waitFor((m) => m.type === "playerLeft" && m.playerId === bia.user.id, "playerLeft da bia");
    await watcher.waitFor((m) => m.type === "deskUpdated" && (m.desk as Message).id === deskId && (m.desk as Message).ownerId === null, "mesa livre");
    expect(server.world.deskIdOf(bia.user.id)).toBeNull();
    expect(server.accounts.tokens.verify(bia.token.token)).toBeNull();
    expect(server.accounts.sessions.lookup(bia.session)).toBeNull();
    expect(server.logs).toContain("ana kicked bia");

    const join = await server.app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "bia", password: "senha-forte-123" } });
    expect(join.statusCode).toBe(200);
    const session = /wf_session=([^;]+)/.exec(String(join.headers["set-cookie"]))![1]!;
    const back = pickerSocket(server, decodeURIComponent(session));
    const welcome = await back.waitFor((m) => m.type === "welcome", "welcome da volta");
    expect(welcome.choosing).toBe(true);
  });

  it("banir: fecha com 4012, o login recusa, aparece nos banidos; desbanir devolve a entrada, sem mesa", async () => {
    const { server, ana, bia, call } = await office();
    const tab = await online(server, bia.session);
    expect((await call(ana.session, "POST", `/api/admin/users/${bia.user.id}/ban`)).statusCode).toBe(204);
    expect(await tab.closed).toBe(4012);
    const login = () => server.app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "bia", password: "senha-forte-123" } });
    expect((await login()).statusCode).toBe(401);
    const banned = await call(ana.session, "GET", "/api/admin/banned");
    expect(banned.statusCode).toBe(200);
    expect(banned.json()).toEqual({ users: [{ id: bia.user.id, name: "bia" }] });
    expect((await call(ana.session, "POST", `/api/admin/users/${bia.user.id}/unban`)).statusCode).toBe(204);
    expect((await login()).statusCode).toBe(200);
    expect(server.world.deskIdOf(bia.user.id)).toBeNull();
    expect((await call(ana.session, "GET", "/api/admin/banned")).json()).toEqual({ users: [] });
    expect(server.logs).toEqual(expect.arrayContaining(["ana banned bia", "ana unbanned bia"]));
  });

  it("ninguém age sobre o dono, nem sobre si mesmo", async () => {
    const { server, dona, ana, call } = await office();
    for (const [method, url] of [
      ["POST", `/api/admin/users/${dona.user.id}/kick`],
      ["POST", `/api/admin/users/${dona.user.id}/ban`],
      ["PUT", `/api/admin/users/${dona.user.id}/admin`],
    ] as const) {
      const response = await call(ana.session, method, url, { admin: false });
      expect(response.statusCode, url).toBe(403);
      expect(code(response)).toBe("admin-target-owner");
    }
    const self = await call(ana.session, "POST", `/api/admin/users/${ana.user.id}/kick`);
    expect(self.statusCode).toBe(403);
    expect(code(self)).toBe("admin-target-self");
    expect(server.accounts.sessions.lookup(dona.session)).not.toBeNull();
    const missing = await call(ana.session, "POST", "/api/admin/users/9999/kick");
    expect(missing.statusCode).toBe(404);
    expect(code(missing)).toBe("no-such-user");
  });

  it("a dona promove: todos recebem playerRole, a promovida age; rebaixada, o próximo pedido dá 403", async () => {
    const { server, dona, bia, caio, call } = await office();
    const donaTab = await online(server, dona.session);
    const biaTab = await online(server, bia.session);
    const welcome = biaTab.messages.find((m) => m.type === "welcome")!;
    expect(welcome.features).toContain("admin");
    expect((welcome.players as Message[]).find((p) => p.id === dona.user.id)!.role).toBe("owner");

    expect((await call(dona.session, "PUT", `/api/admin/users/${bia.user.id}/admin`, { admin: true })).statusCode).toBe(204);
    await donaTab.waitFor((m) => m.type === "playerRole" && m.playerId === bia.user.id && m.role === "admin", "bia admin (dona)");
    await biaTab.waitFor((m) => m.type === "playerRole" && m.playerId === bia.user.id && m.role === "admin", "bia admin (bia)");
    const me = await server.app.inject({ method: "GET", url: "/api/me", headers: { authorization: `Bearer ${bia.session}` } });
    expect(me.json()).toMatchObject({ isAdmin: true, isOwner: false });
    expect((await call(bia.session, "POST", `/api/admin/users/${caio.user.id}/kick`)).statusCode).toBe(204);

    expect((await call(dona.session, "PUT", `/api/admin/users/${bia.user.id}/admin`, { admin: false })).statusCode).toBe(204);
    await donaTab.waitFor((m) => m.type === "playerRole" && m.playerId === bia.user.id && m.role === null, "bia rebaixada");
    const after = await call(bia.session, "POST", `/api/admin/users/${caio.user.id}/kick`);
    expect(after.statusCode).toBe(403);
    expect(code(after)).toBe("not-admin");
    expect(server.logs).toEqual(expect.arrayContaining(["dona promoted bia", "dona demoted bia"]));
  });

  it("expulsar quem ainda escolhe a mesa: fecha com 4011 e ninguém recebe playerLeft", async () => {
    const { server, ana, caio, call } = await office();
    const watcher = await online(server, ana.session);
    const chooser = pickerSocket(server, caio.session);
    await chooser.waitFor((m) => m.type === "welcome" && m.choosing === true, "caio escolhendo");
    expect((await call(ana.session, "POST", `/api/admin/users/${caio.user.id}/kick`)).statusCode).toBe(204);
    expect(await chooser.closed).toBe(4011);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(watcher.messages.some((m) => m.type === "playerLeft")).toBe(false);
  });

  it("expulsar quem está offline: sessões e tokens caem e a mesa fica livre", async () => {
    const { server, ana, bia, call } = await office();
    const watcher = await online(server, ana.session);
    const bridge = bridgeSocket(server, bia.token.token);
    await bridge.opened();
    bridge.send(hello(randomUUID()));
    await waitUntil(() => server.world.deskIdOf(bia.user.id) !== null, 5000, "mesa da bia");
    bridge.ws.close(1000);
    await bridge.closed;
    expect((await call(ana.session, "POST", `/api/admin/users/${bia.user.id}/kick`)).statusCode).toBe(204);
    await watcher.waitFor((m) => m.type === "deskUpdated" && (m.desk as Message).ownerId === null, "mesa livre");
    expect(server.accounts.tokens.verify(bia.token.token)).toBeNull();
    expect(watcher.messages.some((m) => m.type === "playerLeft")).toBe(false);
  });

  it("o 21º pedido de admin no mesmo minuto dá 429 admin-rate", async () => {
    const { ana, call } = await office();
    for (let i = 0; i < 20; i++) expect((await call(ana.session, "GET", "/api/admin/banned")).statusCode).toBe(200);
    const over = await call(ana.session, "GET", "/api/admin/banned");
    expect(over.statusCode).toBe(429);
    expect(code(over)).toBe("admin-rate");
  });

  it("console: ban e unban pelo nome, e o kick também libera a mesa", async () => {
    const { server, bia, caio } = await office();
    const deps = { server, json: { admins: [] } as never, save: () => {}, stop: async () => {} };
    const tab = await online(server, bia.session);
    expect((await runConsoleCommand("ban bia", deps)).reply).toBe("banned bia");
    expect(await tab.closed).toBe(4012);
    expect(server.accounts.users.disabled()).toEqual([{ id: bia.user.id, name: "bia" }]);
    expect((await runConsoleCommand("unban bia", deps)).reply).toBe("unbanned bia");
    expect(server.accounts.users.disabled()).toEqual([]);
    const caioTab = await online(server, caio.session);
    expect(server.world.deskIdOf(caio.user.id)).not.toBeNull();
    expect((await runConsoleCommand("kick caio", deps)).reply).toBe("kicked caio");
    expect(await caioTab.closed).toBe(4011);
    expect(server.world.deskIdOf(caio.user.id)).toBeNull();
    expect((await runConsoleCommand("ban ninguem", deps)).reply).toBe("no account named ninguem");
  });

  it("só o dono que troca de nome vai para a configuração; o admin promovido não vira dono pelo nome novo", async () => {
    const renamed: string[] = [];
    const server = createServer(testConfig({ admins: new Set(["dona"]) }), { dbFile: ":memory:", log: () => {}, onAdminRenamed: (from, to) => renamed.push(`${from}->${to}`) });
    try {
      const dona = await createUser(server.accounts, "dona");
      const ana = await createUser(server.accounts, "ana");
      server.accounts.users.setAdmin(ana.id, true);
      const rename = (id: number, name: string) =>
        server.app.inject({ method: "PUT", url: "/api/me/name", headers: { ...JSON_HEADERS, authorization: `Bearer ${server.accounts.sessions.create(id)}` }, payload: { name } });
      expect((await rename(ana.id, "ana2")).statusCode).toBe(200);
      expect((await rename(dona.id, "dona2")).statusCode).toBe(200);
      expect(renamed).toEqual(["dona->dona2"]);
      expect(server.accounts.users.byId(ana.id)).toMatchObject({ isOwner: false, isAdmin: true });
    } finally {
      await server.app.close();
    }
  });
});
