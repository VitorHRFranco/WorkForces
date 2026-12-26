import { fileURLToPath } from "node:url";
import type { Appearance, DeskStyle, RobotStyle } from "@workforces/protocol";
import type { LightMyRequestResponse } from "fastify";
import { createAccountServices, type AccountServices } from "../../src/accounts/index.js";
import { hashPassword } from "../../src/accounts/passwords.js";
import type { User } from "../../src/accounts/users.js";
import { buildApp } from "../../src/app.js";
import type { ServerConfig } from "../../src/config.js";
import type { PinSource } from "../../src/tls/pin.js";
import type { AppContext } from "../../src/context.js";
import { openDb } from "../../src/db.js";
import { registerApi } from "../../src/http/routes.js";
import { loadMap } from "../../src/map/load-map.js";

export const ORIGIN = "http://localhost:4600";
/** O mapa do repositório (assets/map/office.tmj). */
export const REPO_MAP = fileURLToPath(new URL("../../../../assets/map/office.tmj", import.meta.url));
/** O mapa do repositório já conferido (8 mesas, `mesa-1` a `mesa-8`). */
export const officeMap = () => loadMap(REPO_MAP).map;
export const JSON_HEADERS = { "content-type": "application/json", origin: ORIGIN };

export function testConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    host: "127.0.0.1",
    publicUrl: new URL(ORIGIN),
    dataDir: "",
    mapFile: REPO_MAP,
    floor: null,
    insecure: false,
    trustProxy: false,
    tls: "off",
    pinFile: null,
    officeName: null,
    officePassword: null,
    admins: new Set(),
    ...overrides,
  };
}

export async function setupApi(config: ServerConfig = testConfig(), pin: PinSource | null = null) {
  const clock = { now: 1_700_000_000_000 };
  const logs: string[] = [];
  const ctx: AppContext = { config, office: { officePassword: config.officePassword, admins: new Set(config.admins) }, now: () => clock.now, log: (message) => logs.push(message), pin };
  const accounts = createAccountServices(openDb(":memory:"), ctx.now, ctx.office.admins);
  const revoked: number[] = [];
  const appearanceChanges: { userId: number; appearance: Appearance }[] = [];
  const renames: { userId: number; from: string; to: string }[] = [];
  const deskStyleChanges: { userId: number; style: DeskStyle }[] = [];
  const robotStyleChanges: { userId: number; style: RobotStyle }[] = [];
  const app = buildApp(ctx);
  registerApi(app, { ctx, accounts, onTokenRevoked: (id) => revoked.push(id),
    onAppearanceChanged: (userId, appearance) => appearanceChanges.push({ userId, appearance }),
    onRenamed: (user, from) => renames.push({ userId: user.id, from, to: user.name }),
    onDeskStyleChanged: (userId, style) => deskStyleChanges.push({ userId, style }),
    onRobotStyleChanged: (userId, style) => robotStyleChanges.push({ userId, style }),
  });
  await app.ready();
  return { app, ctx, accounts, clock, logs, revoked, appearanceChanges, renames, deskStyleChanges, robotStyleChanges };
}

/** Cria a conta direto no banco (o admin vem da configuração do servidor, `admins`, e não daqui). */
export async function createUser(accounts: AccountServices, name: string, options: { password?: string } = {}): Promise<User> {
  const user = accounts.users.create(name, await hashPassword(options.password ?? "senha-forte-123"));
  if (!user) throw new Error(`não criou ${name}: o nome já existe`);
  return user;
}

/** "wf_session=..." da resposta, para mandar de volta no cabeçalho cookie. */
export function cookieOf(response: LightMyRequestResponse): string {
  const header = response.headers["set-cookie"];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) throw new Error("sem set-cookie");
  return value.split(";")[0]!;
}

/** O id da sessão (o valor do cookie), para mandar como Bearer, como o app faz. */
export function sessionOf(response: LightMyRequestResponse): string {
  return decodeURIComponent(cookieOf(response).slice("wf_session=".length));
}
