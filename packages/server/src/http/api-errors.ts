import type { ApiErrorBody, ApiErrorCode } from "@workforces/protocol";

/** O texto em inglês de cada erro da API; o app mostra a tradução pelo código (#39). */
const TEXT: Record<ApiErrorCode, string> = {
  "bad-request": "Bad request.",
  forbidden: "Access denied.",
  "not-found": "Not found.",
  "too-large": "Request too large.",
  "json-only": "Use application/json.",
  internal: "Internal server error.",
  origin: "Origin not allowed. Open the office at {origin}.",
  "credentials-required": "Name and password are required.",
  "rate-limited": "Too many attempts. Wait a few minutes.",
  "bad-login": "Invalid name or password.",
  "login-required": "Sign in to your account.",
  "bad-signup": "The name must have 2 to 32 letters, numbers, dots, _ or -. The password must have at least 8 characters.",
  "name-taken": "That name is already taken.",
  "office-password": "The office password is wrong or missing.",
  "bad-appearance": "Invalid appearance.",
  "appearance-rate": "Too many appearance changes. Wait a moment.",
  "bad-desk-style": "Invalid desk style.",
  "desk-style-rate": "Too many desk style changes. Wait a moment.",
  "bad-robot-style": "Invalid robot style.",
  "robot-style-rate": "Too many robot style changes. Wait a moment.",
  "pin-unavailable": "The internal network certificate isn't available yet. Try again in a moment.",
  "bad-token-name": "Give the access a name of 1 to 40 characters.",
  "token-not-found": "Access not found.",
  "bad-token": "Invalid access.",
  "bad-name": "Invalid name. Use 2 to 32 letters, numbers, dots, _ or -.",
  "name-rate": "Too many name changes in a row. Wait a little.",
  "not-admin": "Only office admins can do that.",
  "admin-target-owner": "Admins can't change the office owner.",
  "admin-target-self": "You can't do that to yourself.",
  "admin-rate": "Too many admin actions in a row. Wait a little.",
  "no-such-user": "No such account.",
  "account-disabled": "This account was disabled.",
};

/** O corpo de uma resposta de erro: o código e o texto em inglês. */
export function apiError(code: ApiErrorCode, vars: Record<string, string> = {}): Required<ApiErrorBody> {
  return { error: TEXT[code].replace(/\{(\w+)\}/g, (whole, name: string) => vars[name] ?? whole), code };
}
