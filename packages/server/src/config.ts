import { OFFICE_FLOORS, OfficeName, type OfficeFloor } from "@workforces/protocol";
import { nameKeyOf } from "./accounts/users.js";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface ServerConfig {
  port: number;
  host: string;
  /** Endereço que o navegador usa; define a origem aceita e os links de convite. */
  publicUrl: URL;
  dataDir: string;
  /** O .tmj do escritório; a imagem do tileset fica na mesma pasta. */
  mapFile: string;
  /** O piso a pôr na área das mesas (WF_FLOOR, #126); null: o do mapa. */
  floor: OfficeFloor | null;
  insecure: boolean;
  trustProxy: boolean;
  /** `self-signed`: o servidor fala HTTPS com um certificado próprio (a rede interna), e o pino dele vai nos convites. */
  tls: "off" | "self-signed";
  /** Certificado (PEM) da CA da rede interna, cujo pino vai nos convites; o HTTPS em si fica com o proxy. */
  pinFile: string | null;
  /** O nome do escritório (WF_OFFICE_NAME), entregue no /api/health; null sem nome. */
  officeName: string | null;
  /** A senha do escritório (WF_OFFICE_PASSWORD): só para criar conta; null sem senha. Nunca vai para log nem resposta. */
  officePassword: string | null;
  /** Quem é administrador (WF_ADMINS, nomes separados por vírgula), pela chave do nome (`nameKeyOf`). */
  admins: ReadonlySet<string>;
}

export class ServerConfigError extends Error {}

/** "a, b or c": os valores que valem, para a mensagem de erro. */
export function listOf(values: readonly string[]): string {
  return `${values.slice(0, -1).join(", ")} or ${values.at(-1)}`;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Interfaces que só o próprio computador alcança. */
const LOOPBACK_BINDS = new Set(["localhost", "127.0.0.1", "::1"]);

/**
 * Escutar na rede com o endereço público em HTTP deixa senhas, tokens e terminais sem criptografia para quem acessar
 * pela rede (spec 9, regra 7). Não impede de subir, mas avisa.
 */
export function exposureWarning(config: ServerConfig): string | null {
  if (LOOPBACK_BINDS.has(config.host) || config.publicUrl.protocol === "https:") return null;
  return `listening on ${config.host} with ${config.publicUrl.origin} (no HTTPS): anyone reaching it over the network sends passwords and tokens unencrypted; use HTTPS (WF_TLS=self-signed, or a reverse proxy with a certificate) or keep the server on this computer only (WF_HOST=127.0.0.1)`;
}

const isOn = (value: string | undefined) => value === "1" || value === "true";

export function loadServerConfig(env: NodeJS.ProcessEnv): ServerConfig {
  const rawPort = env.WF_PORT?.trim() || "4600";
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) throw new ServerConfigError(`invalid WF_PORT: ${env.WF_PORT}`);

  let publicUrl: URL;
  try {
    publicUrl = new URL(env.WF_PUBLIC_URL ?? `http://localhost:${port}`);
  } catch {
    throw new ServerConfigError(`invalid WF_PUBLIC_URL: ${env.WF_PUBLIC_URL}`);
  }
  if (publicUrl.protocol !== "http:" && publicUrl.protocol !== "https:") {
    throw new ServerConfigError(`WF_PUBLIC_URL must be http or https: ${env.WF_PUBLIC_URL}`);
  }
  const insecure = isOn(env.WF_INSECURE);
  if (publicUrl.protocol === "http:" && !LOCAL_HOSTS.has(publicUrl.hostname) && !insecure) {
    throw new ServerConfigError(`${publicUrl.origin} uses HTTP without TLS; use https (WF_TLS=self-signed, or a reverse proxy with a certificate) or WF_INSECURE=1`);
  }

  const rawTls = env.WF_TLS?.trim();
  if (rawTls && rawTls !== "self-signed") throw new ServerConfigError(`invalid WF_TLS: ${rawTls} (use self-signed)`);
  const tls = rawTls ? "self-signed" : "off";
  const rawPinFile = env.WF_TLS_PIN_FILE?.trim();
  if (tls === "self-signed" && publicUrl.protocol !== "https:") throw new ServerConfigError("WF_TLS=self-signed requires WF_PUBLIC_URL with https");
  if (rawPinFile && publicUrl.protocol !== "https:") throw new ServerConfigError("WF_TLS_PIN_FILE requires WF_PUBLIC_URL with https");
  if (tls === "self-signed" && rawPinFile) throw new ServerConfigError("use WF_TLS=self-signed or WF_TLS_PIN_FILE, not both");

  const rawName = env.WF_OFFICE_NAME?.trim() ?? "";
  let officeName: string | null = null;
  if (rawName !== "") {
    const parsed = OfficeName.safeParse(rawName);
    if (!parsed.success) throw new ServerConfigError("invalid WF_OFFICE_NAME (1 to 40 characters, one line)");
    officeName = parsed.data;
  }

  const rawFloor = env.WF_FLOOR?.trim() || null;
  const floor = OFFICE_FLOORS.find((id) => id === rawFloor) ?? null;
  if (rawFloor !== null && floor === null) throw new ServerConfigError(`invalid WF_FLOOR: use ${listOf(OFFICE_FLOORS)}`);

  const officePassword = env.WF_OFFICE_PASSWORD && env.WF_OFFICE_PASSWORD.trim() !== "" ? env.WF_OFFICE_PASSWORD : null;
  // O pedido de entrar aceita até 200 caracteres: uma senha maior nunca conferiria.
  if (officePassword !== null && officePassword.length > 200) throw new ServerConfigError("WF_OFFICE_PASSWORD must have up to 200 characters");
  const admins = new Set((env.WF_ADMINS ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "").map(nameKeyOf));

  return {
    port,
    host: env.WF_HOST ?? "127.0.0.1",
    publicUrl,
    dataDir: env.WF_DATA_DIR ?? join(homedir(), ".workforces-server"),
    // src/ e dist/ ficam no mesmo nível: ../../../assets aponta para a pasta assets da raiz do repositório nos dois.
    mapFile: env.WF_MAP ? resolve(env.WF_MAP) : fileURLToPath(new URL("../../../assets/map/office.tmj", import.meta.url)),
    floor,
    insecure,
    trustProxy: isOn(env.WF_TRUST_PROXY),
    tls,
    pinFile: rawPinFile ? resolve(rawPinFile) : null,
    officeName,
    officePassword,
    admins,
  };
}
