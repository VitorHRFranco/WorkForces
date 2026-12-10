import { CLOSE_CODES } from "@workforces/protocol";
import { disableUser, type AccountServices } from "../accounts/index.js";
import { roleOf } from "../accounts/users.js";
import type { SocketControl } from "../realtime/sockets.js";

/**
 * As ações de administração (#71), as mesmas para o app e para o console do servidor dedicado: o banco primeiro (para a
 * pessoa não voltar pela porta de trás), depois as conexões e a tela.
 */
export interface AdminActions {
  /** Derruba sessões e tokens da ponte, tira a mesa e fecha tudo com 4011; a pessoa pode entrar de novo com a senha. */
  kick(userId: number): void;
  /** Desativa a conta (sem sessões, tokens nem mesa) e fecha tudo com 4012. */
  ban(userId: number): void;
  /** Reativa a conta banida, sem mesa. */
  unban(userId: number): void;
  /** Promove a admin ou tira o admin, e avisa o mapa. */
  setAdmin(userId: number, admin: boolean): void;
  /** O papel da pessoa pode ter mudado por fora (o `op`/`deop` do console): o mapa passa a mostrar o de agora. */
  refreshRole(userId: number): void;
}

export function createAdminActions(accounts: AccountServices, sockets: SocketControl): AdminActions {
  const refreshRole = (userId: number) => {
    const user = accounts.users.byId(userId);
    if (user) sockets.setRole(userId, roleOf(user));
  };
  return {
    kick(userId) {
      accounts.sessions.deleteForUser(userId);
      accounts.tokens.revokeAllForUser(userId);
      accounts.desks.release(userId);
      sockets.removeUser(userId, CLOSE_CODES.kicked);
    },
    ban(userId) {
      disableUser(accounts, userId);
      sockets.removeUser(userId, CLOSE_CODES.banned);
    },
    unban(userId) {
      accounts.users.enable(userId);
    },
    setAdmin(userId, admin) {
      accounts.users.setAdmin(userId, admin);
      refreshRole(userId);
    },
    refreshRole,
  };
}
