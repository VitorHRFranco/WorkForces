import { createHash, X509Certificate } from "node:crypto";
import type { TlsAnchor } from "@workforces/protocol";
import { Agent, fetch as undiciFetch } from "undici";
import { readCapped } from "./read-capped.js";

const ANCHOR_TIMEOUT_MS = 5_000;
/** Um certificado cabe em poucos KiB; mais que isso não é a âncora. */
const MAX_ANCHOR_BYTES = 64 * 1024;
/** Teto da âncora já normalizada; o `offices.json` usa o mesmo, para o que a rede aceita ser sempre o que o arquivo lê. */
export const MAX_ANCHOR_LENGTH = 16_384;

/** O pino de um certificado: SHA-256 do DER em base64url. Cópia da do servidor (o app não depende do pacote dele). */
export function pinOfCertificate(pem: string): string {
  return createHash("sha256").update(new X509Certificate(pem).raw).digest("base64url");
}

/**
 * Busca a âncora do escritório e confere com o pino do convite. A conexão aqui não valida o certificado (ainda não há
 * em quem confiar): quem vale é o pino, e depois só a âncora guardada é aceita.
 */
export async function fetchAnchor(
  url: string,
  pin: string,
  timeoutMs?: number,
): Promise<{ ok: true; anchor: string } | { ok: false; error: "unreachable" | "mismatch" }> {
  const agent = new Agent({ connect: { rejectUnauthorized: false } });
  try {
    const response = await undiciFetch(new URL("/api/tls/anchor", url), { dispatcher: agent, redirect: "manual", signal: AbortSignal.timeout(timeoutMs ?? ANCHOR_TIMEOUT_MS) });
    if (!response.ok) return { ok: false, error: "unreachable" };
    const body = await readCapped(response, MAX_ANCHOR_BYTES);
    if (body === null) return { ok: false, error: "unreachable" };
    const { anchor } = JSON.parse(new TextDecoder().decode(body)) as Partial<TlsAnchor>;
    // Mais de um certificado seria confiança extra que o pino não cobre; só um vale como âncora.
    if (typeof anchor !== "string") return { ok: false, error: "unreachable" };
    // Vários certificados: o escritório respondeu, mas com uma âncora que o pino não cobre (#17).
    if ((anchor.match(/-----BEGIN /g) ?? []).length !== 1) return { ok: false, error: "mismatch" };
    // Só o certificado conferido é guardado: o texto em volta (ou além) dele nunca vira confiança.
    const normalized = new X509Certificate(anchor).toString();
    if (normalized.length > MAX_ANCHOR_LENGTH) return { ok: false, error: "unreachable" };
    return pinOfCertificate(normalized) === pin ? { ok: true, anchor: normalized } : { ok: false, error: "mismatch" };
  } catch {
    // Rede, tempo, JSON ou PEM que não se lê: de fora, é o escritório que não respondeu direito.
    return { ok: false, error: "unreachable" };
  } finally {
    await agent.close().catch(() => {});
  }
}

/**
 * Confiar no certificado na primeira conexão, como o SSH (#42). `http:` (só localhost) não tem certificado. Com um
 * certificado comum (as CAs do sistema aceitam), pino e âncora ficam nulos, como hoje. Senão, busca a âncora sem validar,
 * calcula o pino e confirma que é ela que o TLS apresenta (um `/api/health` que só confia nela); se não for, recusa.
 */
export async function trustOnFirstUse(
  url: string,
  timeoutMs: number = ANCHOR_TIMEOUT_MS,
): Promise<{ ok: true; pin: string | null; anchor: string | null } | { ok: false; error: "unreachable" | "bad-anchor" }> {
  if (new URL(url).protocol === "http:") return { ok: true, pin: null, anchor: null };
  const health = async (anchor: string | null): Promise<"ok" | "tls" | "down"> => {
    try {
      const response = await officeFetch(anchor)(new URL("/api/health", url), { redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
      await response.body?.cancel();
      return response.ok ? "ok" : "down";
    } catch (error) {
      return isTlsTrustError(error) ? "tls" : "down";
    }
  };
  const system = await health(null);
  if (system === "ok") return { ok: true, pin: null, anchor: null };
  if (system === "down") return { ok: false, error: "unreachable" };
  const agent = new Agent({ connect: { rejectUnauthorized: false } });
  let anchor: string;
  try {
    const response = await undiciFetch(new URL("/api/tls/anchor", url), { dispatcher: agent, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return { ok: false, error: "unreachable" };
    const body = await readCapped(response, MAX_ANCHOR_BYTES);
    if (body === null) return { ok: false, error: "unreachable" };
    const raw = (JSON.parse(new TextDecoder().decode(body)) as Partial<TlsAnchor>).anchor;
    if (typeof raw !== "string") return { ok: false, error: "unreachable" };
    // Mais de um certificado: respondeu, mas não dá para saber em qual confiar (#17).
    if ((raw.match(/-----BEGIN /g) ?? []).length !== 1) return { ok: false, error: "bad-anchor" };
    anchor = new X509Certificate(raw).toString();
    if (anchor.length > MAX_ANCHOR_LENGTH) return { ok: false, error: "unreachable" };
  } catch {
    return { ok: false, error: "unreachable" };
  } finally {
    await agent.close().catch(() => {});
  }
  // A conferência cria o agente dessa âncora; se ela não vale (ou não responde), o agente não fica guardado à toa (#46).
  const hadAgent = agents.has(anchor);
  if ((await health(anchor)) !== "ok") {
    if (!hadAgent) dropAgent(anchor);
    return { ok: false, error: "unreachable" };
  }
  return { ok: true, pin: pinOfCertificate(anchor), anchor };
}

/** O erro é de certificado que o sistema não conhece (e não de rede)? */
function isTlsTrustError(error: unknown): boolean {
  for (let current: unknown = error; current; current = (current as { cause?: unknown }).cause) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && TLS_TRUST_CODES.has(code)) return true;
  }
  return false;
}

const TLS_TRUST_CODES = new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_UNTRUSTED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

/** Quantos agentes (um por âncora) ficam guardados; passando disso, sai o usado há mais tempo. */
export const MAX_CACHED_AGENTS = 8;

/** Um agente por âncora (a chave vazia é o do sistema): reaproveita as conexões abertas. A ordem do Map é a do último uso. */
const agents = new Map<string, Agent>();

/** Fecha e esquece o agente de uma âncora (o próximo uso cria outro). */
function dropAgent(anchor: string): void {
  const agent = agents.get(anchor);
  if (!agent) return;
  agents.delete(anchor);
  void agent.close().catch(() => {});
}

/** Quantos agentes estão guardados (para os testes). */
export function cachedAgentCount(): number {
  return agents.size;
}

function agentFor(anchor: string | null): Agent {
  const key = anchor ?? "";
  let agent = agents.get(key);
  if (agent) {
    agents.delete(key);
  } else {
    // O nome do certificado não vale: o endereço do convite pode ser um IP, e quem prova o escritório é a âncora.
    agent = new Agent(anchor === null ? {} : { connect: { ca: anchor, checkServerIdentity: () => undefined } });
  }
  agents.set(key, agent);
  // `close` (e não `destroy`) espera os pedidos em andamento do agente despejado terminarem.
  while (agents.size > MAX_CACHED_AGENTS) dropAgent(agents.keys().next().value!);
  return agent;
}

/** O `fetch` de um escritório: com âncora, confia só nela; sem, só nas CAs do sistema. */
export function officeFetch(anchor: string | null): typeof fetch {
  const dispatcher = agentFor(anchor);
  type Args = Parameters<typeof undiciFetch>;
  // O único cast que fica: o `fetch` do undici e o do Node têm tipos de Response diferentes (o mesmo objeto em tempo de
  // execução). Usar o `fetch` global com este `dispatcher` misturaria duas versões do undici.
  return ((input: Args[0], init?: Args[1]) => undiciFetch(input, { ...init, dispatcher })) as unknown as typeof fetch;
}

/** As opções de TLS do `ws` para um escritório: com âncora, confia só nela. */
export function socketTls(anchor: string | null): { ca?: string; checkServerIdentity?: () => undefined } {
  return anchor === null ? {} : { ca: anchor, checkServerIdentity: () => undefined };
}
