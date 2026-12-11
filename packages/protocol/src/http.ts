import { z } from "zod";

/** 2 a 32 letras, números, ponto, sublinhado ou hífen. */
export const USER_NAME_PATTERN = /^[\p{L}\p{N}._-]{2,32}$/u;
export const MIN_PASSWORD_LENGTH = 8;

/** Cadastro (aceitar convite). */
export const Credentials = z.object({
  // NFC antes do padrão: nome colado em NFD (acento como marca combinante) não é recusado.
  name: z.string().normalize("NFC").regex(USER_NAME_PATTERN),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
});
export type Credentials = z.infer<typeof Credentials>;

/** Trocar o nome da própria conta (`PUT /api/me/name`): a mesma regra do cadastro. */
export const RenameRequest = z.object({ name: z.string().normalize("NFC").regex(USER_NAME_PATTERN) });
export type RenameRequest = z.infer<typeof RenameRequest>;

/** Login: não revela as regras de cadastro. */
export const LoginRequest = z.object({ name: z.string().min(1).max(64), password: z.string().min(1).max(200) });
export type LoginRequest = z.infer<typeof LoginRequest>;

/** Entrar num escritório (#42): nome existente entra com a senha; nome novo cria a conta (com a senha do escritório, se houver). */
export const JoinRequest = z.object({
  name: z.string().min(1).max(64),
  password: z.string().min(1).max(200),
  officePassword: z.string().max(200).optional(),
});
export type JoinRequest = z.infer<typeof JoinRequest>;

export const CreateTokenRequest = z.object({ name: z.string().trim().min(1).max(40) });
export type CreateTokenRequest = z.infer<typeof CreateTokenRequest>;

export interface TokenInfo {
  id: number;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface TokenCreated {
  id: number;
  name: string;
  /** Mostrado uma única vez. */
  token: string;
}

/** Resposta de `GET /api/tls/anchor`: o certificado (PEM) em que o app confia para falar com este servidor. */
export interface TlsAnchor {
  anchor: string;
}

export interface WhoAmI {
  name: string;
}

/** O que deu errado num pedido à API (#39): o app traduz pelo código; o texto em inglês fica para quem lê o JSON. */
export const API_ERROR_CODES = [
  "bad-request",
  "forbidden",
  "not-found",
  "too-large",
  "json-only",
  "internal",
  "origin",
  "credentials-required",
  "rate-limited",
  "bad-login",
  "login-required",
  "bad-signup",
  "name-taken",
  "office-password",
  "bad-appearance",
  "appearance-rate",
  "bad-desk-style",
  "desk-style-rate",
  "bad-robot-style",
  "robot-style-rate",
  "pin-unavailable",
  "bad-token-name",
  "token-not-found",
  "bad-token",
  "bad-name",
  "name-rate",
  "not-admin",
  "admin-target-owner",
  "admin-target-self",
  "admin-rate",
  "no-such-user",
  "account-disabled",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface ApiErrorBody {
  error: string;
  /** Servidores de antes do #39 não mandam. */
  code?: ApiErrorCode;
}

/**
 * A lotação que o `/api/health` informa (#70): pessoas no mapa e mesas com dono. A mesa fica com a conta mesmo offline,
 * então dá para ter pouca gente online e o escritório cheio para quem é novo. Vem de fora: só números coerentes valem.
 */
export const Occupancy = z
  .object({
    // Só vai a quem tem sessão no escritório: sem conta, o /api/health diz só as mesas.
    online: z.number().int().min(0).max(10_000).optional(),
    desksTaken: z.number().int().min(0).max(10_000),
    desksTotal: z.number().int().min(0).max(10_000),
  })
  .refine((o) => o.desksTaken <= o.desksTotal, "mais mesas ocupadas que mesas");
export type Occupancy = z.infer<typeof Occupancy>;

/** Sem mesa livre. Um escritório sem mesas nunca está "cheio". */
export const officeFull = (o: Occupancy): boolean => o.desksTotal > 0 && o.desksTaken >= o.desksTotal;

/** Resposta de `GET /api/admin/banned` (#71): as contas banidas, por nome. */
export const BannedUser = z.object({ id: z.number().int().min(1), name: z.string() });
export type BannedUser = z.infer<typeof BannedUser>;
export const BannedList = z.object({ users: z.array(BannedUser) });
export type BannedList = z.infer<typeof BannedList>;
