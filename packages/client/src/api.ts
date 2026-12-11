import { API_ERROR_CODES, type ApiErrorBody, type BannedList, type ApiErrorCode, type Appearance, type DeskStyle, type RobotStyle, type Me, type TokenCreated, type TokenInfo } from "@workforces/protocol";
import { t } from "./i18n";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** O código do servidor (#39); servidores mais antigos não mandam. */
    readonly code?: ApiErrorCode,
  ) {
    super(message);
  }
}

export function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return t("common.unreachable");
  // Pelo código, no idioma do app; sem código (servidor de antes do #39), o texto que veio.
  return error.code ? t(`server.${error.code}`) : error.message;
}

/** Fora de GET, sempre JSON com corpo: o servidor exige application/json (proteção contra CSRF). O processo principal repassa sem Origin nem cookie, com a sessão como Bearer. */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: "same-origin" };
  if (method !== "GET") {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body ?? {});
  }
  const response = await fetch(path, init);
  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => ({}))) as Partial<ApiErrorBody>;
  if (!response.ok) {
    const code = API_ERROR_CODES.find((known) => known === data.code);
    throw new ApiError(response.status, data.error ?? t("common.httpError", { status: response.status }), code);
  }
  return data as T;
}

export const api = {
  me: () => request<Me>("GET", "/api/me"),
  /** O nome do escritório aberto (texto de fora: a página só o mostra como texto). */
  health: () => request<{ ok: boolean; name?: string | null; passwordRequired?: boolean; occupancy?: unknown }>("GET", "/api/health"),
  login: (name: string, password: string) => request<Me>("POST", "/api/login", { name, password }),
  logout: () => request<void>("POST", "/api/logout"),
  /** Entrar num escritório (#42): nome que existe entra; nome novo cria a conta (com a senha do escritório, se pedida). */
  join: (name: string, password: string, officePassword?: string) =>
    request<Me>("POST", "/api/join", officePassword === undefined ? { name, password } : { name, password, officePassword }),
  listTokens: () => request<TokenInfo[]>("GET", "/api/tokens"),
  createToken: (name: string) => request<TokenCreated>("POST", "/api/tokens", { name }),
  revokeToken: (id: number) => request<void>("DELETE", `/api/tokens/${id}`),
  /** Manda a aparência do perfil ao escritório (o servidor avisa todo mundo, inclusive você). */
  setAppearance: (appearance: Appearance) => request<void>("PUT", "/api/me/appearance", appearance),
  setDeskStyle: (style: DeskStyle) => request<void>("PUT", "/api/me/desk-style", style),
  setRobotStyle: (style: RobotStyle) => request<void>("PUT", "/api/me/robot-style", style),
  setName: (name: string) => request<Me>("PUT", "/api/me/name", { name }),
  /** Administração (#71): o servidor confere se quem pede é admin e se o alvo não é o dono nem a própria pessoa. */
  admin: {
    kick: (userId: number) => request<void>("POST", `/api/admin/users/${userId}/kick`),
    ban: (userId: number) => request<void>("POST", `/api/admin/users/${userId}/ban`),
    unban: (userId: number) => request<void>("POST", `/api/admin/users/${userId}/unban`),
    setAdmin: (userId: number, admin: boolean) => request<void>("PUT", `/api/admin/users/${userId}/admin`, { admin }),
    banned: () => request<BannedList>("GET", "/api/admin/banned"),
  },
  /** O .tmj do escritório (o mesmo que o servidor usa para as mesas). */
  map: () => request<unknown>("GET", "/map/map.tmj"),
};
