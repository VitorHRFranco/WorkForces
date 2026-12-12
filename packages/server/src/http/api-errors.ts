import type { ApiErrorBody, ApiErrorCode } from "@workforces/protocol";

/** O texto em inglês de cada erro da API; o app mostra a tradução pelo código (#39). */
const TEXT: Record<ApiErrorCode, string> = {
  "bad-request": "bad request",
  forbidden: "access denied",
  "not-found": "not found",
  "too-large": "request too large",
  "json-only": "use application/json",
  internal: "internal server error",
  origin: "origin not allowed; open the office at {origin}",
  "credentials-required": "name and password are required",
  "rate-limited": "too many attempts; wait a few minutes",
  "bad-login": "invalid name or password",
  "login-required": "log in",
  "bad-signup": "name with 2 to 32 letters, numbers, dot, _ or -; password with at least 8 characters",
  "name-taken": "that name is already taken",
  "office-password": "wrong or missing office password",
  "bad-appearance": "invalid appearance",
  "appearance-rate": "too many appearance changes; wait a moment",
  "bad-desk-style": "invalid desk style",
  "desk-style-rate": "too many desk style changes; wait a moment",
  "bad-robot-style": "invalid robot style",
  "robot-style-rate": "too many robot style changes; wait a moment",
  "pin-unavailable": "the internal network certificate isn't available yet; try again in a moment",
  "bad-token-name": "give the token a name of 1 to 40 characters",
  "token-not-found": "token not found",
  "bad-token": "invalid token",
  "bad-name": "invalid name: 2 to 32 letters, numbers, dot, _ or -",
  "name-rate": "too many name changes in a row; wait a little",
  "not-admin": "only office admins can do that",
  "admin-target-owner": "the office owner can't be changed by admins",
  "admin-target-self": "you can't do that to yourself",
  "admin-rate": "too many admin actions in a row; wait a little",
  "no-such-user": "no such account",
  "account-disabled": "this account was disabled",
};

/** O corpo de uma resposta de erro: o código e o texto em inglês. */
export function apiError(code: ApiErrorCode, vars: Record<string, string> = {}): Required<ApiErrorBody> {
  return { error: TEXT[code].replace(/\{(\w+)\}/g, (whole, name: string) => vars[name] ?? whole), code };
}
