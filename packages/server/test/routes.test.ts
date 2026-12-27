import { LEGACY } from "@workforces/protocol";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { JSON_HEADERS, ORIGIN, cookieOf, createUser, sessionOf, setupApi, testConfig } from "./helpers/setup.js";

describe("/api/health", () => {
  it("responde o nome do escritório, ou null, e se pede senha (nunca a senha)", async () => {
    const named = await setupApi(testConfig({ officeName: "Loja", officePassword: "segredo-do-time" }));
    const response = await named.app.inject({ method: "GET", url: "/api/health" });
    expect(response.json()).toEqual({ ok: true, name: "Loja", passwordRequired: true });
    expect(response.body).not.toContain("segredo");
    const plain = await setupApi();
    expect((await plain.app.inject({ method: "GET", url: "/api/health" })).json()).toEqual({ ok: true, name: null, passwordRequired: false });
  });
});

describe("login e sessão", () => {
  it("login certo devolve o usuário e um cookie protegido", async () => {
    const { app, accounts } = await setupApi(testConfig({ admins: new Set(["ana"]) }));
    await createUser(accounts, "ana", {});
    const response = await app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "ANA", password: "senha-forte-123" } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ name: "ana", isAdmin: true });
    const cookie = String(response.headers["set-cookie"]);
    expect(cookie).toMatch(/^wf_session=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=1209600$/);
    const me = await app.inject({ method: "GET", url: "/api/me", headers: { cookie: cookieOf(response) } });
    expect(me.json()).toMatchObject({ name: "ana" });
    expect(String(me.headers["set-cookie"])).toBe(`${cookieOf(response)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1209600`);
  });

  it("uma rajada simultânea respeita o limite", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana");
    const wrong = () => app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "ana", password: "errada-errada" } });
    const responses = await Promise.all(Array.from({ length: 20 }, wrong));
    const codes = responses.map((r) => r.statusCode);
    expect(codes.filter((c) => c === 401)).toHaveLength(10);
    expect(codes.filter((c) => c === 429)).toHaveLength(10);
  });

  it("cookie ganha Secure quando o endereço público é https", async () => {
    const { app, accounts } = await setupApi(testConfig({ publicUrl: new URL("https://workforces.exemplo") }));
    await createUser(accounts, "ana");
    const response = await app.inject({
      method: "POST",
      url: "/api/login",
      headers: { "content-type": "application/json", origin: "https://workforces.exemplo" },
      payload: { name: "ana", password: "senha-forte-123" },
    });
    expect(String(response.headers["set-cookie"])).toMatch(/; Secure$/);
  });

  it("senha errada dá 401 e o excesso de tentativas dá 429", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana");
    const wrong = () => app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "ana", password: "errada-errada" } });
    expect((await wrong()).statusCode).toBe(401);
    for (let i = 0; i < 9; i++) await wrong();
    const blocked = await app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "ana", password: "senha-forte-123" } });
    expect(blocked.statusCode).toBe(429);
  });

  it("logout apaga a sessão", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana");
    const login = await app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "ana", password: "senha-forte-123" } });
    const cookie = cookieOf(login);
    const logout = await app.inject({ method: "POST", url: "/api/logout", headers: { ...JSON_HEADERS, cookie }, payload: {} });
    expect(logout.statusCode).toBe(204);
    expect(String(logout.headers["set-cookie"])).toContain("Max-Age=0");
    expect((await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).statusCode).toBe(401);
  });
});

describe("proteção contra requisição forjada", () => {
  it("com cookie, recusa POST de outra origem ou sem origem; text/plain e formulário dão 415", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana");
    const login = await app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "ana", password: "senha-forte-123" } });
    const cookie = cookieOf(login);
    const payload = JSON.stringify({ name: "ana", password: "senha-forte-123" });
    const foreign = await app.inject({ method: "POST", url: "/api/login", headers: { "content-type": "application/json", origin: "https://malicioso.exemplo", cookie }, payload });
    expect(foreign.statusCode).toBe(403);
    const noOrigin = await app.inject({ method: "POST", url: "/api/login", headers: { "content-type": "application/json", cookie }, payload });
    expect(noOrigin.statusCode).toBe(403);
    const plain = await app.inject({ method: "POST", url: "/api/login", headers: { "content-type": "text/plain", origin: ORIGIN }, payload });
    expect(plain.statusCode).toBe(415);
    const form = await app.inject({ method: "POST", url: "/api/login", headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }, payload: "name=ana&password=senha-forte-123" });
    expect(form.statusCode).toBe(415);
    for (const response of [foreign, noOrigin, plain, form]) expect(response.headers["set-cookie"]).toBeUndefined();
  });

  it("sem cookie, Origin de outro endereço também é recusada (DNS rebinding)", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana");
    const rebound = await app.inject({ method: "POST", url: "/api/login", headers: { "content-type": "application/json", origin: "http://malicioso.exemplo:4600" }, payload: { name: "ana", password: "senha-forte-123" } });
    expect(rebound.statusCode).toBe(403);
    expect(rebound.headers["set-cookie"]).toBeUndefined();
    const own = await app.inject({ method: "POST", url: "/api/login", headers: { "content-type": "application/json", origin: ORIGIN }, payload: { name: "ana", password: "senha-forte-123" } });
    expect(own.statusCode).toBe(200);
  });
});

describe("proteção contra requisição forjada (caminho codificado)", () => {
  it("caminho codificado não escapa da proteção", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana", {});
    const login = await app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "ana", password: "senha-forte-123" } });
    const cookie = cookieOf(login);
    const plain = { cookie, "content-type": "text/plain" };
    expect((await app.inject({ method: "POST", url: "/%61pi/logout", headers: plain, payload: "x" })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/%61pi/invites", headers: plain, payload: "x" })).statusCode).toBe(403);
    expect((await app.inject({ method: "DELETE", url: "/api/tokens/1", headers: { cookie } })).statusCode).toBe(403);
  });
});

describe("entrar pelo /api/join (#42)", () => {
  const join = (app: Awaited<ReturnType<typeof setupApi>>["app"], payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url: "/api/join", headers: JSON_HEADERS, payload });

  it("nome novo, sem senha no escritório: cria a conta e já entra", async () => {
    const { app, accounts } = await setupApi();
    const response = await join(app, { name: "ana", password: "senha-forte-123" });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ name: "ana", isAdmin: false });
    expect(cookieOf(response)).toMatch(/^wf_session=/);
    expect(accounts.users.count()).toBe(1);
  });

  it("nome novo com a senha do escritório errada ou faltando: 403 e nada é criado", async () => {
    const { app, accounts } = await setupApi(testConfig({ officePassword: "segredo-do-time" }));
    for (const officePassword of [undefined, "errada"]) {
      const response = await join(app, { name: "ana", password: "senha-forte-123", ...(officePassword === undefined ? {} : { officePassword }) });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ error: "The office password is wrong or missing.", code: "office-password" });
    }
    expect(accounts.users.count()).toBe(0);
    expect((await join(app, { name: "ana", password: "senha-forte-123", officePassword: "segredo-do-time" })).statusCode).toBe(201);
  });

  it("nome que existe: entra com a senha certa, mesmo com a senha do escritório errada", async () => {
    const { app, accounts } = await setupApi(testConfig({ officePassword: "segredo-do-time" }));
    await createUser(accounts, "ana");
    const response = await join(app, { name: "ana", password: "senha-forte-123", officePassword: "errada" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ name: "ana" });
  });

  it("duas entradas ao mesmo tempo com o mesmo nome novo: uma cria a conta, a outra não vira dona dela (#46)", async () => {
    const { app, accounts } = await setupApi();
    const responses = await Promise.all([join(app, { name: "ana", password: "senha-forte-123" }), join(app, { name: "ana", password: "outra-senha-456" })]);
    const statuses = responses.map((response) => response.statusCode).sort();
    expect(statuses[0]).toBe(201);
    // A segunda chega no meio do scrypt (409, nome com dono) ou depois (401, senha errada da conta que já existe).
    expect([401, 409]).toContain(statuses[1]);
    expect(accounts.users.count()).toBe(1);
  });

  it("nome que existe com a senha errada, em qualquer caixa ou forma: bad-login, sem criar nem trocar a senha", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana");
    for (const name of ["ana", "ANA", "\uff21\uff4e\uff41"]) {
      const response = await join(app, { name, password: "outra-senha-123" });
      expect(response.statusCode).toBe(401);
      expect(response.json().code).toBe("bad-login");
    }
    expect(accounts.users.count()).toBe(1);
    expect(await accounts.users.authenticate("ana", "senha-forte-123")).not.toBeNull();
  });

  it("regras de cadastro valem para o nome novo", async () => {
    const { app } = await setupApi();
    expect((await join(app, { name: "bia", password: "curta" })).json().code).toBe("bad-signup");
    expect((await join(app, { name: "nome com espaço", password: "senha-forte-123" })).json().code).toBe("bad-signup");
  });

  it("o 31º pedido do mesmo IP dá 429, para nomes novos e existentes", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana");
    // 20 nomes novos recusados e 10 senhas erradas de um nome que existe (o limite por nome é 10): 30 contra o IP.
    for (let i = 0; i < 20; i++) await join(app, { name: `x${i}`, password: "curta" });
    for (let i = 0; i < 10; i++) await join(app, { name: "ana", password: "errada-errada" });
    expect((await join(app, { name: "zed", password: "senha-forte-123" })).statusCode).toBe(429);
  });

  it("criar conta conta contra o IP: a 31ª criação do mesmo IP dá 429", async () => {
    const { app, accounts } = await setupApi();
    for (let i = 0; i < 30; i++) expect((await join(app, { name: `p${i}`, password: "senha-forte-123" })).statusCode).toBe(201);
    expect((await join(app, { name: "p30", password: "senha-forte-123" })).statusCode).toBe(429);
    expect(accounts.users.count()).toBe(30);
  });

  it("rota desconhecida responde 404 no formato da API", async () => {
    const { app } = await setupApi();
    const response = await app.inject({ method: "GET", url: "/nao-existe" });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "Not found.", code: "not-found" });
  });

  it("isAdmin segue o WF_ADMINS da configuração", async () => {
    const { app } = await setupApi(testConfig({ admins: new Set(["ana"]) }));
    expect((await join(app, { name: "Ana", password: "senha-forte-123" })).json()).toMatchObject({ isAdmin: true });
    expect((await join(app, { name: "bia", password: "senha-forte-123" })).json()).toMatchObject({ isAdmin: false });
  });

  it("as rotas de convite não existem mais", async () => {
    const { app } = await setupApi();
    expect((await app.inject({ method: "POST", url: "/api/invites", headers: JSON_HEADERS, payload: {} })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/invites/abc" })).statusCode).toBe(404);
  });
});

describe("pino do certificado", () => {
  const PIN = "A".repeat(43);
  const fakePin = (value: { pin: string; anchor: string } | null) => ({ current: () => value });

  it("GET /api/tls/anchor entrega a âncora sem sessão", async () => {
    const { app } = await setupApi(testConfig(), fakePin({ pin: PIN, anchor: "PEM" }));
    const response = await app.inject({ method: "GET", url: "/api/tls/anchor" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ anchor: "PEM" });
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("GET /api/tls/anchor: 404 sem pino configurado e 503 quando ainda não existe", async () => {
    const none = await setupApi();
    const missing = await none.app.inject({ method: "GET", url: "/api/tls/anchor" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: "Not found.", code: "not-found" });
    const waiting = await setupApi(testConfig(), fakePin(null));
    const response = await waiting.app.inject({ method: "GET", url: "/api/tls/anchor" });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: "The internal network certificate isn't available yet. Try again in a moment.", code: "pin-unavailable" });
  });
});

describe("tokens da ponte", () => {
  it("cria, lista, valida no whoami e revoga avisando o tempo real", async () => {
    const { app, accounts, revoked, logs } = await setupApi();
    await createUser(accounts, "ana");
    const cookie = cookieOf(await app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "ana", password: "senha-forte-123" } }));
    const created = await app.inject({ method: "POST", url: "/api/tokens", headers: { ...JSON_HEADERS, cookie }, payload: { name: "notebook" } });
    expect(created.statusCode).toBe(201);
    const { id, token } = created.json() as { id: number; token: string };
    expect(token).toMatch(/^wf_/);
    const list = await app.inject({ method: "GET", url: "/api/tokens", headers: { cookie } });
    expect(list.json()).toEqual([{ id, name: "notebook", createdAt: expect.any(Number), lastUsedAt: null }]);
    const who = await app.inject({ method: "GET", url: "/api/bridge/whoami", headers: { authorization: `Bearer ${token}` } });
    expect(who.json()).toEqual({ name: "ana" });
    const used = await app.inject({ method: "GET", url: "/api/tokens", headers: { cookie } });
    expect((used.json() as { lastUsedAt: number | null }[])[0]?.lastUsedAt).not.toBeNull();
    const del = await app.inject({ method: "DELETE", url: `/api/tokens/${id}`, headers: { ...JSON_HEADERS, cookie }, payload: {} });
    expect(del.statusCode).toBe(204);
    expect(revoked).toEqual([id]);
    expect((await app.inject({ method: "GET", url: "/api/bridge/whoami", headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(401);
    expect(logs.join("\n")).not.toContain(token);
  });

  it("não revoga token de outra pessoa", async () => {
    const { app, accounts, revoked } = await setupApi();
    const ana = await createUser(accounts, "ana");
    await createUser(accounts, "bia");
    const anaToken = accounts.tokens.create(ana.id, "notebook");
    const biaCookie = cookieOf(await app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: { name: "bia", password: "senha-forte-123" } }));
    const del = await app.inject({ method: "DELETE", url: `/api/tokens/${anaToken.id}`, headers: { ...JSON_HEADERS, cookie: biaCookie }, payload: {} });
    expect(del.statusCode).toBe(404);
    expect(revoked).toEqual([]);
    expect(accounts.tokens.isValid(anaToken.id)).toBe(true);
  });
});

describe("erros da API", () => {
  it("JSON quebrado e corpo grande demais respondem em inglês, com o código, no formato de sempre", async () => {
    const { app } = await setupApi();
    const broken = await app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: "{" });
    expect(broken.statusCode).toBe(400);
    expect(broken.json()).toEqual({ error: "Bad request.", code: "bad-request" });
    const huge = await app.inject({ method: "POST", url: "/api/login", headers: JSON_HEADERS, payload: JSON.stringify({ name: "x".repeat(70_000), password: "y" }) });
    expect(huge.statusCode).toBe(413);
    expect(huge.json()).toEqual({ error: "Request too large.", code: "too-large" });
  });

  it("erro inesperado vira 500 em inglês e vai para o log com o padrão da rota, nunca com a URL", async () => {
    const logs: string[] = [];
    const app = buildApp({ config: testConfig(), office: { officePassword: null, admins: new Set() }, now: () => 0, log: (message) => logs.push(message), pin: null });
    app.get("/api/quebra/:code", async () => {
      throw new Error("o banco caiu");
    });
    const response = await app.inject({ method: "GET", url: "/api/quebra/codigo-secreto-123" });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: "Internal server error.", code: "internal" });
    expect(logs).toEqual(["internal error on GET /api/quebra/:code: o banco caiu"]);
    await app.close();
  });
});

describe("sessão por Bearer (o app)", () => {
  const APP_JSON = { "content-type": "application/json" };

  it("o app entra sem Origin e sem cookie, e a sessão vale como Bearer na API", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana", {});
    const login = await app.inject({ method: "POST", url: "/api/login", headers: APP_JSON, payload: { name: "ana", password: "senha-forte-123" } });
    expect(login.statusCode).toBe(200);
    const bearer = { authorization: `Bearer ${sessionOf(login)}` };
    expect((await app.inject({ method: "GET", url: "/api/me", headers: bearer })).json()).toMatchObject({ name: "ana" });
    expect((await app.inject({ method: "POST", url: "/api/tokens", headers: { ...APP_JSON, ...bearer }, payload: { name: "app" } })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/api/logout", headers: { ...APP_JSON, ...bearer }, payload: {} })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: "/api/me", headers: bearer })).statusCode).toBe(401);
  });

  it("sem cookie, o JSON continua obrigatório", async () => {
    const { app, accounts } = await setupApi();
    await createUser(accounts, "ana");
    const plain = await app.inject({ method: "POST", url: "/api/login", headers: { "content-type": "text/plain" }, payload: JSON.stringify({ name: "ana", password: "senha-forte-123" }) });
    expect(plain.statusCode).toBe(415);
    expect(plain.headers["set-cookie"]).toBeUndefined();
  });

  it("token da ponte não vale como sessão, e sessão não vale como token da ponte", async () => {
    const { app, accounts } = await setupApi();
    const ana = await createUser(accounts, "ana");
    const { token } = accounts.tokens.create(ana.id, "notebook");
    const session = accounts.sessions.create(ana.id);
    expect((await app.inject({ method: "GET", url: "/api/me", headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/bridge/whoami", headers: { authorization: `Bearer ${session}` } })).statusCode).toBe(401);
  });
});

describe("PUT /api/me/appearance", () => {
  async function ana() {
    const env = await setupApi();
    const user = await createUser(env.accounts, "ana");
    const cookie = `wf_session=${env.accounts.sessions.create(user.id)}`;
    const put = (payload: unknown, headers: Record<string, string> = { ...JSON_HEADERS, cookie }) =>
      env.app.inject({ method: "PUT", url: "/api/me/appearance", headers, payload: payload as object });
    return { ...env, user, cookie, put };
  }

  it("aceita uma aparência válida: grava, avisa uma vez e responde 204", async () => {
    const { put, accounts, user, appearanceChanges } = await ana();
    const response = await put(LEGACY[2]);
    expect(response.statusCode).toBe(204);
    expect(accounts.appearances.get(user.id)).toEqual(LEGACY[2]);
    expect(appearanceChanges).toEqual([{ userId: user.id, appearance: LEGACY[2] }]);
  });

  it("sem sessão dá 401", async () => {
    const { put, appearanceChanges } = await ana();
    const response = await put(LEGACY[2], JSON_HEADERS);
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: "Sign in to your account.", code: "login-required" });
    expect(appearanceChanges).toHaveLength(0);
  });

  it("aparência inválida dá 400 e nada é gravado", async () => {
    const { put, accounts, user, appearanceChanges } = await ana();
    const female = LEGACY.find((a) => a.body === "feminine")!;
    const male = LEGACY.find((a) => a.body === "masculine")!;
    const bodies = [{ ...female, beard: "facial-01" }, { ...male, hair: { ...male.hair, style: "short-99" } }, {}];
    for (const body of bodies) {
      const response = await put(body);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: "Invalid appearance.", code: "bad-appearance" });
    }
    expect(accounts.appearances.get(user.id)).toBeNull();
    expect(appearanceChanges).toHaveLength(0);
  });

  it("sem application/json dá 415", async () => {
    const { app, cookie } = await ana();
    const response = await app.inject({ method: "PUT", url: "/api/me/appearance", headers: { origin: ORIGIN, cookie, "content-type": "text/plain" }, payload: "x" });
    expect(response.statusCode).toBe(415);
  });

  it("o 31º pedido no mesmo minuto dá 429, sem gravar nem avisar", async () => {
    const { put, accounts, user, appearanceChanges } = await ana();
    for (let i = 0; i < 30; i++) expect((await put(LEGACY[i % 2])).statusCode).toBe(204);
    const response = await put(LEGACY[2]);
    expect(response.statusCode).toBe(429);
    expect(response.json()).toEqual({ error: "Too many appearance changes. Wait a moment.", code: "appearance-rate" });
    expect(appearanceChanges).toHaveLength(30);
    expect(accounts.appearances.get(user.id)).toEqual(LEGACY[1]);
  });

  it("a mesma aparência de novo dá 204 sem gravar de novo nem avisar; outra avisa", async () => {
    const { put, appearanceChanges } = await ana();
    expect((await put(LEGACY[4])).statusCode).toBe(204);
    expect((await put(LEGACY[4])).statusCode).toBe(204);
    expect(appearanceChanges).toHaveLength(1);
    expect((await put(LEGACY[5])).statusCode).toBe(204);
    expect(appearanceChanges).toHaveLength(2);
  });
});

describe("PUT /api/me/name", () => {
  async function ana(config = testConfig()) {
    const env = await setupApi(config);
    const user = await createUser(env.accounts, "ana");
    await createUser(env.accounts, "bia");
    const cookie = `wf_session=${env.accounts.sessions.create(user.id)}`;
    const put = (payload: unknown, headers: Record<string, string> = { ...JSON_HEADERS, cookie }) =>
      env.app.inject({ method: "PUT", url: "/api/me/name", headers, payload: payload as object });
    return { ...env, user, cookie, put };
  }

  it("sem sessão é 401; nome fora da regra é 400; nome de outra conta é 409", async () => {
    const { put } = await ana();
    expect((await put({ name: "Chefe" }, JSON_HEADERS)).json()).toMatchObject({ code: "login-required" });
    const bad = await put({ name: "a b" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ code: "bad-name" });
    const taken = await put({ name: "Bia" });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({ code: "name-taken" });
  });

  it("nome livre: 200 com o nome novo, o /api/me já com ele, e avisa uma vez; o mesmo nome de novo não avisa", async () => {
    const { put, app, cookie, user, renames } = await ana();
    const response = await put({ name: "Chefe" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ id: user.id, name: "Chefe", isAdmin: false, isOwner: false });
    expect((await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json()).toMatchObject({ name: "Chefe" });
    expect((await put({ name: "Chefe" })).statusCode).toBe(200);
    expect(renames).toEqual([{ userId: user.id, from: "ana", to: "Chefe" }]);
  });

  it("só maiúsculas mudam: aceita, como a mesma conta", async () => {
    const { put } = await ana();
    const response = await put({ name: "Ana" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ name: "Ana" });
  });

  it("o admin renomeado continua admin", async () => {
    const { put, app, cookie } = await ana(testConfig({ admins: new Set(["ana"]) }));
    expect((await put({ name: "Chefe" })).json()).toMatchObject({ name: "Chefe", isAdmin: true });
    expect((await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json()).toMatchObject({ isAdmin: true });
  });

  it("o 11º pedido no mesmo minuto é 429", async () => {
    const { put } = await ana();
    for (let i = 0; i < 10; i++) expect((await put({ name: i % 2 ? "Ana" : "ana" })).statusCode).toBe(200);
    const blocked = await put({ name: "Chefe" });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ code: "name-rate" });
  });
});

describe("Bearer com cookie de outra origem", () => {
  it("o cookie presente obriga a origem certa, mesmo com Bearer válido", async () => {
    const { app, accounts } = await setupApi();
    const ana = await createUser(accounts, "ana");
    const session = accounts.sessions.create(ana.id);
    const response = await app.inject({
      method: "POST",
      url: "/api/tokens",
      headers: { "content-type": "application/json", authorization: `Bearer ${session}`, cookie: `wf_session=${session}`, origin: "https://malicioso.exemplo" },
      payload: { name: "app" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: "origin" });
  });
});

describe("PUT /api/me/desk-style (#63)", () => {
  const style = { v: 1, desk: "gray", laptop: "light", plant: "flowers", toy: "duck" } as const;

  async function ana() {
    const env = await setupApi();
    const user = await createUser(env.accounts, "ana");
    const cookie = `wf_session=${env.accounts.sessions.create(user.id)}`;
    const put = (payload: unknown, headers: Record<string, string> = { ...JSON_HEADERS, cookie }) =>
      env.app.inject({ method: "PUT", url: "/api/me/desk-style", headers, payload: payload as object });
    return { ...env, user, put };
  }

  it("estilo válido: grava, avisa uma vez e responde 204; o mesmo de novo responde 204 sem avisar", async () => {
    const { put, accounts, user, deskStyleChanges } = await ana();
    expect((await put(style)).statusCode).toBe(204);
    expect(accounts.deskStyles.get(user.id)).toEqual(style);
    expect((await put({ toy: "duck", plant: "flowers", laptop: "light", desk: "gray", v: 1 })).statusCode).toBe(204);
    expect(deskStyleChanges).toEqual([{ userId: user.id, style }]);
  });

  it("sem sessão dá 401; estilo inválido dá 400 bad-desk-style e nada é gravado", async () => {
    const { put, accounts, user, deskStyleChanges } = await ana();
    expect((await put(style, JSON_HEADERS)).statusCode).toBe(401);
    for (const bad of [{ ...style, desk: "pink" }, { ...style, v: 2 }, {}]) {
      const response = await put(bad);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: "bad-desk-style" });
    }
    expect(accounts.deskStyles.get(user.id)).toBeNull();
    expect(deskStyleChanges).toHaveLength(0);
  });

  it("muitas trocas seguidas dão 429 desk-style-rate", async () => {
    const { put } = await ana();
    const colors = ["wood", "white", "black", "gray"] as const;
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await put({ ...style, desk: colors[i % 4] })).statusCode;
    expect(last).toBe(429);
  });
});
