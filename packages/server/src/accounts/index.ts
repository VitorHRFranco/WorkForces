import type { Db } from "../db.js";
import { AppearanceStore } from "./appearances.js";
import { DeskStyleStore } from "./desk-styles.js";
import { RobotStyleStore } from "./robot-styles.js";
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
  robotStyles: RobotStyleStore;
}

/**
 * `admins`: as chaves dos nomes dos donos do escritório (WF_ADMINS / `admins` do server.json); o servidor não tem conta
 * própria (#42). Os admins promovidos pelo app ficam no banco (#71).
 */
export function createAccountServices(db: Db, now: () => number, admins: ReadonlySet<string> = new Set()): AccountServices {
  const isOwner = (name: string) => admins.has(nameKeyOf(name));
  const users = new UserStore(db, now, isOwner);
  return {
    users, sessions: new SessionStore(db, now, isOwner), tokens: new TokenStore(db, now, isOwner), desks: new DeskStore(db),
    appearances: new AppearanceStore(db), deskStyles: new DeskStyleStore(db), robotStyles: new RobotStyleStore(db),
  };
}

/** Desativa a conta e derruba tudo o que ela abriu; conexões vivas caem na próxima varredura. */
export function disableUser(accounts: AccountServices, userId: number): void {
  accounts.users.disable(userId);
  accounts.sessions.deleteForUser(userId);
  accounts.tokens.revokeAllForUser(userId);
}
