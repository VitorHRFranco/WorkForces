import { Appearance, appearanceKey, CreateTokenRequest, DeskStyle, deskStyleKey, RobotStyle, robotStyleKey, Credentials, JoinRequest, LoginRequest, RenameRequest, type Me, type TlsAnchor } from "@workforces/protocol";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AccountServices } from "../accounts/index.js";
import { hashPassword, verifyPassword } from "../accounts/passwords.js";
import { nameKeyOf, type User } from "../accounts/users.js";
import type { AppContext } from "../context.js";
import { bearerToken, clearedSessionCookie, originAllowed, sessionCookie, sessionIdOf } from "./cookies.js";
import { AttemptLimiter } from "./limiter.js";
import { apiError } from "./api-errors.js";

export interface ApiDeps {
  ctx: AppContext;
  accounts: AccountServices;
  /** Chamado depois de revogar um token, para derrubar as conexões vivas dele. */
  onTokenRevoked(tokenId: number): void;
  /** Chamado depois de gravar uma aparência nova, para avisar quem está online. */
  onAppearanceChanged(userId: number, appearance: Appearance): void;
  /** Chamado depois de gravar um estilo de mesa novo (#63), para avisar quem está online. */
  onDeskStyleChanged(userId: number, style: DeskStyle): void;
  /** Chamado depois de gravar um estilo de robô novo (#75), para avisar quem está online. */
  onRobotStyleChanged(userId: number, style: RobotStyle): void;
  /** A conta trocou de nome (`user` já com o nome novo e o admin certo); `from` é o nome de antes. */
  onRenamed(user: User, from: string): void;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);


export function toMe(user: User): Me {
  return { id: user.id, name: user.name, isAdmin: user.isAdmin, isOwner: user.isOwner };
}

export function registerApi(app: FastifyInstance, deps: ApiDeps): void {
  const { ctx, accounts } = deps;
  const origin = ctx.config.publicUrl.origin;
  const secure = ctx.config.publicUrl.protocol === "https:";
  const byIp = new AttemptLimiter(30, LOGIN_WINDOW_MS, ctx.now);
  const byName = new AttemptLimiter(10, LOGIN_WINDOW_MS, ctx.now);
  const appearanceChanges = new AttemptLimiter(30, 60_000, ctx.now);
  const nameChanges = new AttemptLimiter(10, 60_000, ctx.now);
  const deskStyleChanges = new AttemptLimiter(30, 60_000, ctx.now);
  const robotStyleChanges = new AttemptLimiter(30, 60_000, ctx.now);
  const currentUser = (request: FastifyRequest) => accounts.sessions.lookup(sessionIdOf(request.headers));

  // Contra requisição forjada: origem exata quando o pedido diz de onde vem ou leva cookie (`originAllowed`), e JSON sempre
  // (application/json força a pré-checagem do navegador, que este servidor não aprova).
  app.addHook("onRequest", async (request, reply) => {
    if (!STATE_CHANGING.has(request.method)) return;
    if (!originAllowed(request.headers, origin)) return reply.code(403).send(apiError("origin", { origin }));
    if (!String(request.headers["content-type"] ?? "").startsWith("application/json")) {
      return reply.code(415).send(apiError("json-only"));
    }
  });

  app.post("/api/login", async (request, reply) => {
    const body = LoginRequest.safeParse(request.body);
    if (!body.success) return reply.code(400).send(apiError("credentials-required"));
    const ipKey = request.ip;
    const nameKey = nameKeyOf(body.data.name);
    // Registra antes do scrypt: uma rajada simultânea não passa toda pelo limite.
    if (!byIp.tryAcquire(ipKey)) return reply.code(429).send(apiError("rate-limited"));
    if (!byName.tryAcquire(nameKey)) {
      byIp.release(ipKey);
      return reply.code(429).send(apiError("rate-limited"));
    }
    const user = await accounts.users.authenticate(body.data.name, body.data.password);
    if (!user) return reply.code(401).send(apiError("bad-login"));
    if (user === "disabled") return reply.code(403).send(apiError("account-disabled"));
    byIp.release(ipKey);
    byName.reset(nameKey);
    return reply.header("set-cookie", sessionCookie(accounts.sessions.create(user.id), secure)).send(toMe(user));
  });

  // A senha do escritório vira hash uma vez por valor (o console pode trocá-la, #45); a comparação é sempre contra o hash.
  let officeHash: { value: string; hash: Promise<string> } | null = null;
  const currentOfficeHash = (): Promise<string> | null => {
    const value = ctx.office.officePassword;
    if (value === null) return null;
    if (officeHash?.value !== value) officeHash = { value, hash: hashPassword(value) };
    return officeHash.hash;
  };

  // Entrar num escritório (#42): nome que existe entra com a senha (como o login); nome novo cria a conta, com a senha do
  // escritório se houver. Os mesmos limites do login, por IP e por nome.
  app.post("/api/join", async (request, reply) => {
    const body = JoinRequest.safeParse(request.body);
    if (!body.success) return reply.code(400).send(apiError("credentials-required"));
    const { name, password, officePassword } = body.data;
    const ipKey = request.ip;
    const nameKey = nameKeyOf(name);
    if (!byIp.tryAcquire(ipKey)) return reply.code(429).send(apiError("rate-limited"));
    if (!byName.tryAcquire(nameKey)) {
      byIp.release(ipKey);
      return reply.code(429).send(apiError("rate-limited"));
    }
    if (accounts.users.nameTaken(name)) {
      const user = await accounts.users.authenticate(name, password);
      if (!user) return reply.code(401).send(apiError("bad-login"));
      if (user === "disabled") return reply.code(403).send(apiError("account-disabled"));
      byIp.release(ipKey);
      byName.reset(nameKey);
      return reply.header("set-cookie", sessionCookie(accounts.sessions.create(user.id), secure)).send(toMe(user));
    }
    const hash = currentOfficeHash();
    if (hash !== null && !(await verifyPassword(officePassword ?? "", await hash))) {
      return reply.code(403).send(apiError("office-password"));
    }
    const credentials = Credentials.safeParse({ name, password });
    if (!credentials.success) return reply.code(400).send(apiError("bad-signup"));
    const user = accounts.users.create(credentials.data.name, await hashPassword(credentials.data.password));
    // Outra entrada criou o mesmo nome no meio do scrypt: para esta, o nome já tem dono.
    if (!user) return reply.code(409).send(apiError("name-taken"));
    // Criar conta continua contando contra o IP (cada pessoa cria uma): sem isso, um IP criaria contas sem limite.
    byName.reset(nameKey);
    return reply.code(201).header("set-cookie", sessionCookie(accounts.sessions.create(user.id), secure)).send(toMe(user));
  });

  app.post("/api/logout", async (request, reply) => {
    const sessionId = sessionIdOf(request.headers);
    if (sessionId) accounts.sessions.delete(sessionId);
    return reply.code(204).header("set-cookie", clearedSessionCookie(secure)).send();
  });

  app.get("/api/me", async (request, reply) => {
    const sessionId = sessionIdOf(request.headers);
    const user = accounts.sessions.lookup(sessionId);
    if (!user || !sessionId) return reply.code(401).send(apiError("login-required"));
    return reply.header("set-cookie", sessionCookie(sessionId, secure)).send(toMe(user));
  });

  app.put("/api/me/appearance", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send(apiError("login-required"));
    const body = Appearance.safeParse(request.body);
    if (!body.success) return reply.code(400).send(apiError("bad-appearance"));
    if (!appearanceChanges.tryAcquire(String(user.id))) return reply.code(429).send(apiError("appearance-rate"));
    // A mesma aparência de novo (cada entrada manda a do perfil) não grava nem avisa todo mundo outra vez.
    const stored = accounts.appearances.get(user.id);
    if (stored && appearanceKey(stored) === appearanceKey(body.data)) return reply.code(204).send();
    accounts.appearances.set(user.id, body.data);
    deps.onAppearanceChanged(user.id, body.data);
    return reply.code(204).send();
  });

  // O estilo da mesa (#63) vem do perfil do app, como a aparência: vale em todo escritório.
  app.put("/api/me/desk-style", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send(apiError("login-required"));
    const body = DeskStyle.safeParse(request.body);
    if (!body.success) return reply.code(400).send(apiError("bad-desk-style"));
    if (!deskStyleChanges.tryAcquire(String(user.id))) return reply.code(429).send(apiError("desk-style-rate"));
    // O mesmo estilo de novo (cada entrada manda o do perfil) não grava nem avisa todo mundo outra vez.
    const stored = accounts.deskStyles.get(user.id);
    if (stored && deskStyleKey(stored) === deskStyleKey(body.data)) return reply.code(204).send();
    accounts.deskStyles.set(user.id, body.data);
    deps.onDeskStyleChanged(user.id, body.data);
    return reply.code(204).send();
  });

  // O estilo do robô (#75) vem do perfil do app, como o da mesa: vale para todos os agentes da pessoa em todo escritório.
  app.put("/api/me/robot-style", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send(apiError("login-required"));
    const body = RobotStyle.safeParse(request.body);
    if (!body.success) return reply.code(400).send(apiError("bad-robot-style"));
    if (!robotStyleChanges.tryAcquire(String(user.id))) return reply.code(429).send(apiError("robot-style-rate"));
    // O mesmo estilo de novo (cada entrada manda o do perfil) não grava nem avisa todo mundo outra vez.
    const stored = accounts.robotStyles.get(user.id);
    if (stored && robotStyleKey(stored) === robotStyleKey(body.data)) return reply.code(204).send();
    accounts.robotStyles.set(user.id, body.data);
    deps.onRobotStyleChanged(user.id, body.data);
    return reply.code(204).send();
  });

  // Trocar o nome (o nome do perfil do app vale para todos os escritórios): a conta é a mesma, só o nome muda. Admin segue a
  // conta: a chave do nome antigo troca pela do novo no conjunto de admins que vale no ar.
  app.put("/api/me/name", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send(apiError("login-required"));
    const body = RenameRequest.safeParse(request.body);
    if (!body.success) return reply.code(400).send(apiError("bad-name"));
    if (!nameChanges.tryAcquire(String(user.id))) return reply.code(429).send(apiError("name-rate"));
    if (body.data.name === user.name) return reply.send(toMe(user));
    // O nome de um dono da configuração que ainda não tem conta não pode ser tomado: quem o pegasse viraria dono (#71).
    if (!user.isOwner && ctx.office.admins.has(nameKeyOf(body.data.name))) return reply.code(409).send(apiError("name-taken"));
    const result = accounts.users.rename(user.id, body.data.name);
    if (result === "taken") return reply.code(409).send(apiError("name-taken"));
    const admins = ctx.office.admins;
    if (admins.delete(nameKeyOf(user.name))) admins.add(nameKeyOf(result.name));
    const owner = admins.has(nameKeyOf(result.name));
    const renamed: User = { ...result, isOwner: owner, isAdmin: owner || result.isAdmin };
    deps.onRenamed(renamed, user.name);
    return reply.send(toMe(renamed));
  });

  // O app busca a âncora aqui (sem sessão) para confiar neste servidor; o pino do convite garante que é o certificado certo.
  app.get("/api/tls/anchor", async (_request, reply) => {
    if (!ctx.pin) return reply.code(404).send(apiError("not-found"));
    const current = ctx.pin.current();
    if (!current) return reply.code(503).send(apiError("pin-unavailable"));
    const body: TlsAnchor = { anchor: current.anchor };
    return reply.header("cache-control", "no-store").send(body);
  });

  app.get("/api/tokens", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send(apiError("login-required"));
    return accounts.tokens.list(user.id);
  });

  app.post("/api/tokens", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send(apiError("login-required"));
    const body = CreateTokenRequest.safeParse(request.body);
    if (!body.success) return reply.code(400).send(apiError("bad-token-name"));
    return reply.code(201).send(accounts.tokens.create(user.id, body.data.name));
  });

  app.delete<{ Params: { id: string } }>("/api/tokens/:id", async (request, reply) => {
    const user = currentUser(request);
    if (!user) return reply.code(401).send(apiError("login-required"));
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || !accounts.tokens.revoke(user.id, id)) return reply.code(404).send(apiError("token-not-found"));
    deps.onTokenRevoked(id);
    return reply.code(204).send();
  });

  app.get("/api/bridge/whoami", async (request, reply) => {
    const auth = accounts.tokens.verify(bearerToken(request.headers.authorization));
    if (!auth) return reply.code(401).send(apiError("bad-token"));
    accounts.tokens.touch(auth.tokenId);
    return { name: auth.user.name };
  });
}
