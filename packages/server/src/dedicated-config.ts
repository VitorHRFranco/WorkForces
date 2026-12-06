import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OfficeName } from "@workforces/protocol";
import { z } from "zod";
import { nameKeyOf } from "./accounts/users.js";
import type { ServerConfig } from "./config.js";

/** O `server.json` do servidor dedicado (#45): o que quem hospeda edita, e o que o console grava. */
export interface ServerJson {
  name: string | null;
  port: number;
  officePassword: string | null;
  admins: string[];
  dataDir: string;
}

export const DEFAULT_SERVER_JSON: ServerJson = { name: null, port: 4600, officePassword: null, admins: [], dataDir: "data" };

const ServerJsonSchema = z.object({
  name: OfficeName.nullable(),
  port: z.number().int().min(1).max(65535),
  officePassword: z.string().min(1).max(200).nullable(),
  admins: z.array(z.string().trim().min(1).max(64)),
  dataDir: z.string().min(1),
});

const FILE = "server.json";

/** Grava com 2 espaços e quebra de linha no fim (o formato que a pessoa vê no editor). */
export function saveServerJson(dir: string, json: ServerJson): void {
  writeFileSync(join(dir, FILE), `${JSON.stringify(json, null, 2)}\n`);
}

/**
 * Grava só os campos que o console mudou: relê o arquivo, troca esses campos e escreve de volta. Assim, uma edição feita
 * depois de o servidor subir e campos extras (um "_comment") ficam. Arquivo que não se lê mais: recusa, sem sobrescrever.
 */
/** Um admin trocou de nome: a lista nova, com o nome novo na mesma posição; null se quem trocou não estava na lista. */
export function renameAdmin(json: ServerJson, from: string, to: string): string[] | null {
  const index = json.admins.findIndex((name) => nameKeyOf(name) === nameKeyOf(from));
  if (index === -1) return null;
  return json.admins.map((name, i) => (i === index ? to : name));
}

export function updateServerJson(dir: string, patch: Partial<ServerJson>): void {
  let current: unknown;
  try {
    current = JSON.parse(readFileSync(join(dir, FILE), "utf8"));
  } catch (error) {
    throw new Error(`server.json no longer parses (${(error as Error).message}); fix it and the change will be saved next time`);
  }
  if (typeof current !== "object" || current === null || Array.isArray(current)) throw new Error("server.json no longer parses (not an object)");
  writeFileSync(join(dir, FILE), `${JSON.stringify({ ...current, ...patch }, null, 2)}\n`);
}

/**
 * Lê o `server.json` da pasta do servidor; sem arquivo, cria o padrão. Arquivo inválido nunca é sobrescrito: o erro diz o
 * campo, e o servidor não sobe.
 */
export function loadServerJson(dir: string): { ok: true; json: ServerJson; created: boolean } | { ok: false; error: string } {
  let text: string;
  try {
    text = readFileSync(join(dir, FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return { ok: false, error: `invalid server.json: server.json: ${(error as Error).message}` };
    try {
      saveServerJson(dir, DEFAULT_SERVER_JSON);
    } catch (error) {
      return { ok: false, error: `couldn't create server.json in ${dir} (${(error as Error).message}); run the server from a folder you can write to` };
    }
    return { ok: true, json: structuredClone(DEFAULT_SERVER_JSON), created: true };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `invalid server.json: server.json: not valid JSON (${(error as Error).message})` };
  }
  const parsed = ServerJsonSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    return { ok: false, error: `invalid server.json: ${issue.path.join(".") || "server.json"}: ${issue.message}` };
  }
  return { ok: true, json: parsed.data, created: false };
}

/** O mapa que vai no pacote, ao lado do servidor (`server/map/office.tmj`); no repositório, o de `assets/map`. */
function mapFileFor(serverFile: string): string {
  const packaged = join(serverFile, "..", "map", "office.tmj");
  try {
    readFileSync(packaged);
    return packaged;
  } catch {
    return fileURLToPath(new URL("../../../assets/map/office.tmj", import.meta.url));
  }
}

/** A configuração do servidor a partir do `server.json`: HTTPS próprio sempre, todas as redes, dados relativos à pasta. */
export function configFromServerJson(dir: string, json: ServerJson, serverFile: string = fileURLToPath(import.meta.url)): ServerConfig {
  return {
    port: json.port,
    host: "0.0.0.0",
    publicUrl: new URL(`https://localhost:${json.port}`),
    dataDir: isAbsolute(json.dataDir) ? json.dataDir : resolve(dir, json.dataDir),
    mapFile: mapFileFor(serverFile),
    insecure: false,
    trustProxy: false,
    tls: "self-signed",
    pinFile: null,
    officeName: json.name,
    officePassword: json.officePassword,
    admins: new Set(json.admins.map(nameKeyOf)),
  };
}
