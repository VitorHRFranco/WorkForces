import type { Db } from "../db.js";
import { AppearanceStore } from "./appearances.js";
import { DeskStyleStore } from "./desk-styles.js";
import { DeskStore } from "./desks.js";
import { SessionStore } from "./sessions.js";
import { TokenStore } from "./tokens.js";
import { nameKeyOf, UserStore } from "./users.js";

export interface AccountServices {
  users: UserStore;
  sessions: SessionStore;
  tokens: TokenStore;
  desks: DeskStore;
  appearances: AppearanceStore;
  deskStyles: DeskStyleStore;
}

/** `admins`: as chaves dos nomes de quem é administrador (WF_ADMINS); o servidor não tem conta própria (#42). */
export function createAccountServices(db: Db, now: () => number, admins: ReadonlySet<string> = new Set()): AccountServices {
  const isAdmin = (name: string) => admins.has(nameKeyOf(name));
  const users = new UserStore(db, now, isAdmin);
  return {
    users, sessions: new SessionStore(db, now, isAdmin), tokens: new TokenStore(db, now, isAdmin), desks: new DeskStore(db),
    appearances: new AppearanceStore(db), deskStyles: new DeskStyleStore(db),
  };
}

/** Desativa a conta e derruba tudo o que ela abriu; conexões vivas caem na próxima varredura. */
export function disableUser(accounts: AccountServices, userId: number): void {
  accounts.users.disable(userId);
  accounts.sessions.deleteForUser(userId);
  accounts.tokens.revokeAllForUser(userId);
}
