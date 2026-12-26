import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerJson } from "../src/dedicated-config.js";
import { runConsoleCommand } from "../src/dedicated-console.js";
import { JSON_HEADERS, createUser } from "./helpers/setup.js";
import { clientSocket, startLiveServer, type LiveServer } from "./helpers/live.js";

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

async function setup() {
  const server = await startLiveServer();
  servers.push(server);
  const json: ServerJson = { name: null, port: 4600, officePassword: null, admins: [], dataDir: "data", plan: "classic", look: "cozy", floor: null };
  const saved: Partial<ServerJson>[] = [];
  const stop = vi.fn(async () => {});
  const run = (line: string) => runConsoleCommand(line, { server, json, save: (patch) => saved.push(structuredClone(patch)), stop });
  return { server, json, saved, stop, run };
}

const me = async (server: LiveServer, name: string) => {
  const login = await server.app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name, password: "senha-forte-123" } });
  return login.json() as { isAdmin: boolean };
};

describe("console do servidor dedicado (#45)", () => {
  it("op e deop gravam o server.json e valem na hora", async () => {
    const { server, json, saved, run } = await setup();
    await createUser(server.accounts, "ana");
    expect(await run("op ana")).toEqual({ reply: "ana is now an owner" });
    expect(json.admins).toEqual(["ana"]);
    expect(saved.at(-1)).toEqual({ admins: ["ana"] });
    expect((await me(server, "ana")).isAdmin).toBe(true);
    expect(await run("deop ana")).toEqual({ reply: "ana is no longer an owner" });
    expect(saved.at(-1)!.admins).toEqual([]);
    expect((await me(server, "ana")).isAdmin).toBe(false);
  });

  it("password troca e tira a senha do escritório na hora", async () => {
    const { server, json, run } = await setup();
    expect(await run("password segredo-novo")).toEqual({ reply: "office password changed" });
    expect(json.officePassword).toBe("segredo-novo");
    const join = (officePassword?: string) =>
      server.app.inject({ method: "POST", url: "/api/join", headers: JSON_HEADERS, payload: { name: "bia", password: "senha-forte-123", ...(officePassword ? { officePassword } : {}) } });
    expect((await join()).statusCode).toBe(403);
    expect((await join("segredo-novo")).statusCode).toBe(201);
    expect(await run("password off")).toEqual({ reply: "office password removed" });
    expect(json.officePassword).toBeNull();
    expect((await server.app.inject({ method: "GET", url: "/api/health" })).json().passwordRequired).toBe(false);
  });

  it("password guarda a senha como foi digitada, e entre aspas define a palavra off", async () => {
    const { json, run } = await setup();
    expect(await run("password  duas   palavras ")).toEqual({ reply: "office password changed" });
    expect(json.officePassword).toBe("duas   palavras");
    expect(await run('password "off"')).toEqual({ reply: "office password changed" });
    expect(json.officePassword).toBe("off");
  });

  it("kick derruba a conexão do mapa e a sessão de quem está lá; a conta continua", async () => {
    const { server, run } = await setup();
    const ana = await createUser(server.accounts, "ana");
    const session = server.accounts.sessions.create(ana.id);
    const socket = clientSocket(server, session);
    await socket.waitFor((m) => m.type === "welcome", "welcome");
    expect(await run("kick ana")).toEqual({ reply: "kicked ana" });
    await socket.closed;
    expect(server.accounts.sessions.lookup(session)).toBeNull();
    expect(server.accounts.users.byId(ana.id)).not.toBeNull();
    expect(await run("kick ninguem")).toEqual({ reply: "no account named ninguem" });
  });

  it("stop desliga e pede para sair com 0; help lista; desconhecido avisa", async () => {
    const { stop, run } = await setup();
    expect((await run("help")).reply).toContain("op <name>");
    expect(await run("voar")).toEqual({ reply: "unknown command; type help" });
    expect(await run("   ")).toEqual({ reply: "" });
    expect(await run("stop")).toEqual({ reply: "stopping", exit: 0 });
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("uma gravação que falha não derruba o servidor: avisa e a mudança vale mesmo assim", async () => {
    const { server, json } = await setup();
    await createUser(server.accounts, "ana");
    const result = await runConsoleCommand("op ana", { server, json, save: () => { throw new Error("disco cheio"); }, stop: async () => {} });
    expect(result.reply).toBe("ana is now an owner (couldn't save server.json: disco cheio)");
    expect((await me(server, "ana")).isAdmin).toBe(true);
  });
});
