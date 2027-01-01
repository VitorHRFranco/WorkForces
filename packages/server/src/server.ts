import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { Appearance, DeskStyle, RobotStyle } from "@workforces/protocol";
import type { User } from "./accounts/users.js";
import { createAccountServices, type AccountServices } from "./accounts/index.js";
import { buildApp } from "./app.js";
import { ServerConfigError, exposureWarning, type ServerConfig } from "./config.js";
import type { AppContext } from "./context.js";
import { openDb } from "./db.js";
import { registerMapRoutes } from "./http/map-routes.js";
import { registerApi } from "./http/routes.js";
import { registerAdminRoutes } from "./http/admin-routes.js";
import { createAdminActions, type AdminActions } from "./admin/actions.js";
import { loadMap, type LoadedMap } from "./map/load-map.js";
import { Boards } from "./realtime/boards.js";
import { Decor } from "./realtime/decor.js";
import { Hub } from "./realtime/hub.js";
import { Schedule } from "./realtime/schedule.js";
import { OfficeStats } from "./realtime/stats.js";
import { World } from "./realtime/world.js";
import { loadOrCreateCertificate } from "./tls/certificate.js";
import { filePin, fixedPin, type PinSource } from "./tls/pin.js";
import { registerSockets, type SocketOptions } from "./realtime/sockets.js";

export interface CreateServerOptions {
  dbFile?: string;
  now?: () => number;
  log?: (message: string) => void;
  graceMs?: number;
  sockets?: SocketOptions;
  /** Substitui o pino da configuração (os testes de rota usam um falso). */
  pin?: PinSource | null;
  /** Um dono trocou de nome (o servidor dedicado grava o nome novo no `server.json`); admin promovido não (#71). */
  onAdminRenamed?: (from: string, to: string) => void;
}

export interface WorkforcesServer {
  app: FastifyInstance;
  ctx: AppContext;
  accounts: AccountServices;
  hub: Hub;
  office: LoadedMap;
  world: World;
  /** Expulsar, banir, desbanir e promover (#71): o mesmo caminho para o app e para o console. */
  admin: AdminActions;
}

/** A planta escolhida tem menos mesas do que pessoas com mesa (#126): o servidor não sobe nela, e nada muda no banco. */
export class PlanTooSmallError extends ServerConfigError {
  constructor(
    readonly people: number,
    readonly desks: number,
  ) {
    super(`the map has ${desks} desks, but ${people} people have one; choose a bigger one or kick who no longer uses the office`);
  }
}

export function defaultLog(message: string): void {
  console.log(`[workforces] ${message}`);
}

/** Monta o servidor sem escutar a porta (os testes usam inject ou listen na porta 0). */
export function createServer(config: ServerConfig, options: CreateServerOptions = {}): WorkforcesServer {
  const office = loadMap(config.mapFile, config.floor);
  let dbFile = options.dbFile;
  if (!dbFile) {
    mkdirSync(config.dataDir, { recursive: true });
    dbFile = join(config.dataDir, "workforces.db");
  }
  const db = openDb(dbFile);
  let https: { key: string; cert: string } | undefined;
  let pin: PinSource | null = null;
  if (config.tls === "self-signed") {
    const { cert, key } = loadOrCreateCertificate(join(config.dataDir, "tls"));
    https = { key, cert };
    pin = fixedPin(cert);
  } else if (config.pinFile) {
    pin = filePin(config.pinFile);
  }
  if (options.pin !== undefined) pin = options.pin;
  const ctx: AppContext = { config, office: { officePassword: config.officePassword, admins: new Set(config.admins) }, now: options.now ?? Date.now, log: options.log ?? defaultLog, pin };
  const accounts = createAccountServices(db, ctx.now, ctx.office.admins);
  const fitted = accounts.desks.fit(office.map.desks.map((desk) => desk.id));
  if (!fitted.ok) {
    db.close();
    throw new PlanTooSmallError(fitted.people, fitted.desks);
  }
  if (fitted.moved > 0) ctx.log(`the map changed: ${fitted.moved} ${fitted.moved === 1 ? "person" : "people"} moved to a free desk`);
  const world = new World(office.map, accounts.desks.owners(), accounts.desks.closedOwners(), accounts.deskStyles.all(), accounts.robotStyles.all());
  const hub = new Hub(
    options.graceMs,
    undefined,
    (viewerId, ownerId) => world.canWatch(viewerId, ownerId),
    (ownerId) => world.isClosed(ownerId),
  );
  // Só números: o /api/health é público (#70). Quantas pessoas estão online só vai a quem tem sessão aqui, para ninguém de
  // fora acompanhar quem está presente; olhar a lotação não renova a sessão.
  const app = buildApp(ctx, https, (sessionId) => {
    const desks = world.desks();
    const lotacao = { desksTaken: desks.filter((desk) => desk.ownerId !== null).length, desksTotal: desks.length };
    return accounts.sessions.lookup(sessionId, { renew: false }) ? { online: world.online().length, ...lotacao } : lotacao;
  });
  const onTokenRevoked = (tokenId: number) => hub.closeBridgesForToken(tokenId);
  const onAppearanceChanged = (userId: number, appearance: Appearance) => {
    // A própria pessoa também recebe o aviso: é por ele que ela atualiza o boneco.
    if (world.setAppearance(userId, appearance)) hub.broadcast({ type: "playerAppearance", playerId: userId, appearance });
  };
  const onDeskStyleChanged = (userId: number, style: DeskStyle) => {
    // A própria pessoa também recebe: é pelo `deskUpdated` que a mesa dela muda na tela.
    for (const desk of world.setDeskStyle(userId, style)) hub.broadcast({ type: "deskUpdated", desk });
  };
  const onRobotStyleChanged = (userId: number, style: RobotStyle) => {
    // A própria pessoa também recebe: é pelo `deskUpdated` que os robôs dela mudam na tela.
    for (const desk of world.setRobotStyle(userId, style)) hub.broadcast({ type: "deskUpdated", desk });
  };
  const onRenamed = (user: User, from: string) => {
    // Só o dono vem da configuração (a conta de quem hospeda): o admin promovido pelo app fica no banco (#71).
    if (user.isOwner) options.onAdminRenamed?.(from, user.name);
    world.renamePlayer(user.id, user.name);
    hub.renameOwner(user.id, user.name);
    hub.broadcast({ type: "playerRenamed", playerId: user.id, name: user.name });
  };
  registerApi(app, { ctx, accounts, onTokenRevoked, onAppearanceChanged, onDeskStyleChanged, onRobotStyleChanged, onRenamed });
  // O dono é reconhecido pelo nome (#71): um nome de dono sem conta fica para quem a criar primeiro.
  for (const key of ctx.office.admins) {
    if (!accounts.users.byNameIncludingDisabled(key)) ctx.log(`owner "${key}" has no account yet: whoever creates it first becomes the owner`);
  }
  const schedule = new Schedule(db);
  const boards = new Boards(db, ctx.now, ctx.log);
  const decor = new Decor(db, basename(config.mapFile), office.map, ctx.now, ctx.log);
  const stats = new OfficeStats(db, ctx.now, ctx.log);
  const sockets = registerSockets(app, { ctx, accounts, hub, world, schedule, boards, decor, stats, mapMark: office.mark }, options.sockets);
  const admin = createAdminActions(accounts, sockets);
  registerAdminRoutes(app, { ctx, accounts, admin });
  registerMapRoutes(app, office);
  app.addHook("onClose", async () => {
    boards.flush();
    stats.tick();
    db.close();
  });
  return { app, ctx, accounts, hub, office, world, admin };
}

/** Sobe o servidor e escreve no log onde ele está. O servidor não tem conta própria: quem é admin vem do WF_ADMINS (#42). */
export async function startServer(config: ServerConfig, options: CreateServerOptions = {}): Promise<WorkforcesServer> {
  const server = createServer(config, options);
  try {
    await server.app.listen({ port: config.port, host: config.host });
  } catch (error) {
    await server.app.close().catch(() => {});
    throw error;
  }
  const { log } = server.ctx;
  log(`office online at ${config.publicUrl.origin} (listening on ${config.host}:${config.port})`);
  if (config.insecure) log("WF_INSECURE on: traffic may not use TLS");
  const exposure = exposureWarning(config);
  if (exposure) log(exposure);
  return server;
}
