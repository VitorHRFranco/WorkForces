import type { BannedUser, PlayerRole } from "@workforces/protocol";
import type { Db } from "../db.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { randomSecret } from "./secrets.js";

export interface User {
  id: number;
  name: string;
  /** Admin da configuração (WF_ADMINS / `admins` do server.json / quem hospeda): intocável pelos outros admins (#71). */
  isOwner: boolean;
  /** Dono ou admin promovido pelo app (`users.is_admin`). */
  isAdmin: boolean;
}

/** A conta como o resto do servidor a vê, a partir da linha do banco e de quem é dono pela configuração. */
export function userOf(row: { id: number; name: string; is_admin: number }, isOwner: (name: string) => boolean): User {
  const owner = isOwner(row.name);
  return { id: row.id, name: row.name, isOwner: owner, isAdmin: owner || row.is_admin === 1 };
}

/** O papel que os outros veem no mapa (#71); null = pessoa comum. */
export function roleOf(user: { isOwner: boolean; isAdmin: boolean }): PlayerRole | null {
  return user.isOwner ? "owner" : user.isAdmin ? "admin" : null;
}

interface UserRow {
  id: number;
  name: string;
  is_admin: number;
  password_hash: string;
  disabled_at: number | null;
}

/** Chave única do nome: NFKC + dobra de caixa (Straße = STRASSE, Ａｎａ = ana, ΟΔΟΣ = οδοσ, Lıvia = Livia). */
export function nameKeyOf(name: string): string {
  return name.normalize("NFKC").toLowerCase().toUpperCase().toLowerCase().normalize("NFKC");
}


export class UserStore {
  private dummyHash: Promise<string> | null = null;

  constructor(
    private readonly db: Db,
    private readonly now: () => number,
    /** Quem é dono vem da configuração do servidor (WF_ADMINS, #42); os admins promovidos ficam no banco (#71). */
    private readonly isOwner: (name: string) => boolean = () => false,
  ) {}

  private toUser(row: UserRow): User {
    return userOf(row, this.isOwner);
  }

  count(): number {
    return (this.db.prepare("select count(*) as n from users").get() as { n: number }).n;
  }

  byId(id: number): User | null {
    const row = this.db.prepare("select * from users where id = ? and disabled_at is null").get(id) as UserRow | undefined;
    return row ? this.toUser(row) : null;
  }

  byIdIncludingDisabled(id: number): (User & { disabled: boolean }) | null {
    const row = this.db.prepare("select * from users where id = ?").get(id) as UserRow | undefined;
    return row ? { ...this.toUser(row), disabled: row.disabled_at !== null } : null;
  }

  byNameIncludingDisabled(name: string): (User & { disabled: boolean }) | null {
    const row = this.db.prepare("select * from users where name_key = ?").get(nameKeyOf(name)) as UserRow | undefined;
    return row ? { ...this.toUser(row), disabled: row.disabled_at !== null } : null;
  }

  nameTaken(name: string): boolean {
    return this.db.prepare("select 1 from users where name_key = ?").get(nameKeyOf(name)) !== undefined;
  }

  /** Use dentro de uma transação que já conferiu `nameTaken`. Conta nova não é admin promovida (`is_admin` 0). */
  insert(name: string, passwordHash: string): User {
    const normalized = name.normalize("NFC");
    const info = this.db
      .prepare("insert into users (name, name_key, password_hash, is_admin, created_at) values (?, ?, ?, 0, ?)")
      .run(normalized, nameKeyOf(normalized), passwordHash, this.now());
    return userOf({ id: Number(info.lastInsertRowid), name: normalized, is_admin: 0 }, this.isOwner);
  }

  /** Cria a conta se o nome estiver livre (conferido na mesma transação); null se o nome já existe. */
  create(name: string, passwordHash: string): User | null {
    return this.db.transaction(() => (this.nameTaken(name) ? null : this.insert(name, passwordHash)))();
  }

  /**
   * Troca o nome da conta (a conta é a mesma: sessões, tokens, mesa e agentes seguem o id). Um nome com a mesma chave da
   * própria conta (só a caixa muda) vale; o de outra conta dá "taken". Conferido na mesma transação.
   */
  rename(id: number, name: string): User | "taken" {
    const normalized = name.normalize("NFC");
    const key = nameKeyOf(normalized);
    return this.db.transaction((): User | "taken" => {
      const owner = this.db.prepare("select id from users where name_key = ?").get(key) as { id: number } | undefined;
      if (owner && owner.id !== id) return "taken";
      this.db.prepare("update users set name = ?, name_key = ? where id = ?").run(normalized, key, id);
      const row = this.db.prepare("select is_admin from users where id = ?").get(id) as { is_admin: number } | undefined;
      return userOf({ id, name: normalized, is_admin: row?.is_admin ?? 0 }, this.isOwner);
    })();
  }

  /**
   * A conta com esse nome e senha; null com nome ou senha errados. Conta desativada (banida, #71) com a senha certa dá
   * "disabled": só quem sabe a senha descobre, e o custo é o mesmo de uma senha errada.
   */
  async authenticate(name: string, password: string): Promise<User | "disabled" | null> {
    const row = this.db.prepare("select * from users where name_key = ?").get(nameKeyOf(name)) as
      | UserRow
      | undefined;
    if (!row) {
      // Mesmo custo de uma senha errada: não revela se o nome existe.
      this.dummyHash ??= hashPassword(randomSecret());
      await verifyPassword(password, await this.dummyHash);
      return null;
    }
    if (!(await verifyPassword(password, row.password_hash))) return null;
    return row.disabled_at !== null ? "disabled" : this.toUser(row);
  }

  disable(id: number): void {
    // Banida perde também o admin promovido (#71): desbanir devolve uma pessoa comum, não um admin esquecido.
    this.db.prepare("update users set disabled_at = coalesce(disabled_at, ?), desk_id = null, is_admin = 0 where id = ?").run(this.now(), id);
  }

  /** Promove a admin ou tira o admin (#71). Não mexe em quem é dono: isso vem da configuração. */
  setAdmin(id: number, admin: boolean): void {
    this.db.prepare("update users set is_admin = ? where id = ?").run(admin ? 1 : 0, id);
  }

  /** Desbane (#71): a conta volta a entrar, sem mesa (o `disable` já a tirou). */
  enable(id: number): void {
    this.db.prepare("update users set disabled_at = null where id = ?").run(id);
  }

  /** As contas ativas do escritório, por nome, só id e nome (convidados da reunião marcada, #124). */
  active(): { id: number; name: string }[] {
    return this.db.prepare("select id, name from users where disabled_at is null order by name_key asc, id asc").all() as { id: number; name: string }[];
  }

  /** As contas desativadas (banidas), por nome. */
  disabled(): BannedUser[] {
    return this.db.prepare("select id, name from users where disabled_at is not null order by name_key").all() as BannedUser[];
  }

  isActive(id: number): boolean {
    return this.byId(id) !== null;
  }
}
