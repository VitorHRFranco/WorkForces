import { Occupancy, OfficeName, type OfficeReach } from "@workforces/protocol";
import type { AuthChange, ForwardTarget } from "../state.js";
import { officeFetch } from "./pinned.js";
import { readCapped } from "./read-capped.js";
import { tr } from "../i18n.js";

const SESSION_COOKIE = "wf_session=";
const FORWARD_TIMEOUT_MS = 15_000;
const HEALTH_TIMEOUT_MS = 3_000;
/** O `/api/health` é pequeno; mais que isto não é de um escritório. */
const HEALTH_MAX_BYTES = 4096;
const BAD_GATEWAY = 502;
const NOT_FOUND = 404;
const BAD_REQUEST = 400;
/** A resposta repassada tem a origem da página: sem isto, um HTML vindo do escritório rodaria com os poderes dela. */
const ISOLATION_HEADERS = { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } as const;
/** Valores de sessão aceitos: ASCII visível, para nunca quebrar o cabeçalho `Authorization` (no HTTP e no WebSocket). */
const SESSION_VALUE = /^[!-~]+$/;
const FORWARDED_PATHS = ["/api/", "/map/"] as const;
/** Só o que a página precisa ler da resposta; o resto (e sobretudo o `set-cookie`) fica no processo principal. */
const PAGE_RESPONSE_HEADERS = ["content-type", "cache-control"] as const;
/** Teto da resposta repassada: o mapa e a API cabem com folga; mais que isso só enche a memória do processo principal. */
export const MAX_FORWARD_BYTES = 8 * 1024 * 1024;
/** Erros do TLS do Node que dizem que o certificado do escritório não é confiável (e não que a rede caiu). */
const CERTIFICATE_ERRORS = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

/** O `wf_session` de um `Set-Cookie`: `set` com o valor, `cleared` se foi apagado, `null` se o cookie não veio. */
export function sessionFromSetCookie(values: readonly string[]): { kind: "set"; value: string } | { kind: "cleared" } | null {
  for (const cookie of values) {
    if (!cookie.startsWith(SESSION_COOKIE)) continue;
    const [pair, ...attributes] = cookie.split(";").map((part) => part.trim());
    const raw = pair.slice(SESSION_COOKIE.length);
    const expired = attributes.some((attribute) => attribute.toLowerCase() === "max-age=0");
    if (expired || raw === "") return { kind: "cleared" };
    try {
      const value = decodeURIComponent(raw);
      return SESSION_VALUE.test(value) ? { kind: "set", value } : null;
    } catch {
      return null;
    }
  }
  return null;
}

export interface Forwarded {
  /** O que a página recebe: nunca leva `set-cookie`. */
  response: Response;
  /** Mudança de sessão pedida pelo escritório (login, convite ou logout). */
  auth: AuthChange | null;
  /** O escritório recusou a sessão que mandamos: ela acabou. */
  unauthorized: boolean;
  /** O nome novo da conta, quando um `PUT /api/me/name` deu certo (#49); null em qualquer outro caso. */
  renamed: string | null;
}

export function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json", ...ISOLATION_HEADERS } });
}

function failed(response: Response): Forwarded {
  return { response, auth: null, unauthorized: false, renamed: null };
}

const fieldOf = (value: unknown, field: "code" | "cause"): unknown => (typeof value === "object" && value !== null ? (value as Record<string, unknown>)[field] : undefined);

/** O `fetch` do Node embrulha o erro do TLS em `cause`; o código diz se o problema é o certificado, e não a rede. */
function certificateErrorCode(error: unknown): string | null {
  const code = [fieldOf(error, "code"), fieldOf(fieldOf(error, "cause"), "code")].find(
    (value): value is string => typeof value === "string" && (CERTIFICATE_ERRORS.has(value) || value.startsWith("CERT_")),
  );
  return code ?? null;
}

/** O texto do erro de certificado: vencido e de outro endereço têm remédio próprio (#19); o resto, confiar de novo. */
function certificateMessage(code: string, host: string, anchored: boolean): string {
  if (code === "CERT_HAS_EXPIRED") return tr("app.forward.certExpired", { host });
  if (code === "ERR_TLS_CERT_ALTNAME_INVALID") return tr("app.forward.certWrongName", { host });
  // Com âncora, o certificado só pode ter mudado depois de você entrar.
  return tr(anchored ? "app.forward.certChanged" : "app.forward.certUntrusted", { host });
}

async function bodyFor(target: ForwardTarget, url: URL, request: Request): Promise<ArrayBuffer> {
  const body = await request.arrayBuffer();
  const joining = request.method === "POST" && url.pathname === "/api/join";
  return joining && target.officePassword ? withOfficePassword(body, target.officePassword) : body;
}

function userNameFrom(body: ArrayBuffer): string | null {
  try {
    const name = (JSON.parse(new TextDecoder().decode(body)) as { name?: unknown }).name;
    return typeof name === "string" ? name : null;
  } catch {
    return null;
  }
}

/**
 * No escritório deste computador, o anfitrião não digita a senha que ele mesmo definiu (#46): o `/api/join` sem
 * `officePassword` leva a senha guardada. Corpo que não é um objeto JSON vai como veio.
 */
export function withOfficePassword(body: ArrayBuffer, officePassword: string): ArrayBuffer {
  try {
    const data: unknown = JSON.parse(new TextDecoder().decode(body));
    if (typeof data !== "object" || data === null || Array.isArray(data)) return body;
    const given = (data as Record<string, unknown>).officePassword;
    if (typeof given === "string" && given !== "") return body;
    return new TextEncoder().encode(JSON.stringify({ ...data, officePassword })).buffer as ArrayBuffer;
  } catch {
    return body;
  }
}

/** Repassa o pedido da página ao escritório aberto, com a sessão como Bearer. A origem vem sempre do `target`, nunca do pedido. */
export async function forwardToOffice(target: ForwardTarget, request: Request, fetchImpl: typeof fetch = officeFetch(target.anchor)): Promise<Forwarded> {
  const incoming = new URL(request.url);
  const url = new URL(target.url);
  url.pathname = incoming.pathname;
  url.search = incoming.search;
  if (!FORWARDED_PATHS.some((prefix) => url.pathname.startsWith(prefix))) return failed(jsonError(NOT_FOUND, tr("app.forward.notFound")));

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType !== null) headers.set("content-type", contentType);
  if (target.session !== null) headers.set("authorization", `Bearer ${target.session}`);

  // O corpo da página é lido antes de falar com o escritório: um erro aqui é da página, e não "o escritório não respondeu" (#19).
  let outgoing: ArrayBuffer | undefined;
  try {
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    outgoing = hasBody ? await bodyFor(target, url, request) : undefined;
  } catch {
    return failed(jsonError(BAD_REQUEST, tr("app.forward.badRequest")));
  }

  let upstream: Response;
  let body: ArrayBuffer | null;
  try {
    upstream = await fetchImpl(url, {
      method: request.method,
      headers,
      body: outgoing,
      redirect: "manual",
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    });
    body = await readCapped(upstream, MAX_FORWARD_BYTES);
  } catch (error) {
    const certificate = certificateErrorCode(error);
    if (certificate !== null) return failed(jsonError(BAD_GATEWAY, certificateMessage(certificate, url.host, target.anchor !== null)));
    return failed(jsonError(BAD_GATEWAY, tr("app.forward.unreachable", { host: url.host })));
  }
  if (body === null) {
    return failed(jsonError(BAD_GATEWAY, tr("app.forward.tooLarge")));
  }
  if (upstream.status >= 300 && upstream.status < 400) {
    return failed(jsonError(BAD_GATEWAY, tr("app.forward.redirect")));
  }
  // Estes status não cabem num `Response`; a página recebe um erro em vez de uma exceção.
  if (upstream.status < 200 || upstream.status > 599 || upstream.status === 205) {
    return failed(jsonError(BAD_GATEWAY, tr("app.forward.garbled", { host: url.host })));
  }

  const cookie = sessionFromSetCookie(upstream.headers.getSetCookie());
  let auth: AuthChange | null = null;
  if (cookie?.kind === "set") {
    const isJson = upstream.ok && (upstream.headers.get("content-type") ?? "").includes("json");
    auth = { session: cookie.value, userName: isJson ? userNameFrom(body) : null };
  } else if (cookie?.kind === "cleared") {
    auth = { session: null, userName: null };
  }

  const pageHeaders = new Headers(ISOLATION_HEADERS);
  for (const name of PAGE_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) pageHeaders.set(name, value);
  }
  return {
    response: new Response(upstream.status === 204 ? null : body, { status: upstream.status, headers: pageHeaders }),
    auth,
    unauthorized: upstream.status === 401 && target.session !== null,
    // A troca de nome deu certo (#49): o app passa a lembrar o nome novo para esta conta.
    renamed: request.method === "PUT" && url.pathname === "/api/me/name" && upstream.ok ? userNameFrom(body) : null,
  };
}

/**
 * O nome e a lotação no corpo do `/api/health`: texto de fora, então só vale um nome válido (uma linha, até 40
 * caracteres) e uma lotação coerente (#70).
 */
function healthFrom(body: ArrayBuffer | null): { name: string | null; occupancy: Occupancy | null } {
  if (body === null) return { name: null, occupancy: null };
  try {
    const data: unknown = JSON.parse(new TextDecoder().decode(body));
    const fields = typeof data === "object" && data !== null ? (data as { name?: unknown; occupancy?: unknown }) : {};
    const name = OfficeName.safeParse(fields.name);
    const occupancy = Occupancy.safeParse(fields.occupancy);
    return { name: name.success ? name.data : null, occupancy: occupancy.success ? occupancy.data : null };
  } catch {
    return { name: null, occupancy: null };
  }
}

/**
 * O escritório responde, e com que nome e lotação? Só pergunta `/api/health`. Com a sessão guardada da conta, o escritório
 * diz também quantas pessoas estão online (#70); sem ela, só as mesas.
 */
export async function checkReachable(url: string, fetchImpl: typeof fetch = officeFetch(null), session: string | null = null): Promise<OfficeReach> {
  try {
    const headers: Record<string, string> = session !== null ? { authorization: `Bearer ${session}` } : {};
    const response = await fetchImpl(new URL("/api/health", url), { redirect: "manual", headers, signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    if (!response.ok) {
      await response.body?.cancel();
      return { up: false, name: null, occupancy: null };
    }
    return { up: true, ...healthFrom(await readCapped(response, HEALTH_MAX_BYTES).catch(() => null)) };
  } catch {
    return { up: false, name: null, occupancy: null };
  }
}
