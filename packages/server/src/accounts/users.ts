import type { Db } from "../db.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { randomSecret } from "./secrets.js";

export interface User {
  id: number;
  name: string;
  isAdmin: boolean;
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
    /** Quem é administrador vem da configuração do servidor (WF_ADMINS), não do banco (#42). */
    private readonly isAdmin: (name: string) => boolean = () => false,
  ) {}

  private toUser(row: UserRow): User {
    return { id: row.id, name: row.name, isAdmin: this.isAdmin(row.name) };
  }

  count(): number {
    return (this.db.prepare("select count(*) as n from users").get() as { n: number }).n;
  }

  byId(id: number): User | null {
    const row = this.db.prepare("select * from users where id = ? and disabled_at is null").get(id) as UserRow | undefined;
    return row ? this.toUser(row) : null;
  }

  byNameIncludingDisabled(name: string): (User & { disabled: boolean }) | null {
    const row = this.db.prepare("select * from users where name_key = ?").get(nameKeyOf(name)) as UserRow | undefined;
    return row ? { ...this.toUser(row), disabled: row.disabled_at !== null } : null;
  }

  nameTaken(name: string): boolean {
    return this.db.prepare("select 1 from users where name_key = ?").get(nameKeyOf(name)) !== undefined;
  }

  /** Use dentro de uma transação que já conferiu `nameTaken`. O `is_admin` do banco fica 0: o admin vem da configuração. */
  insert(name: string, passwordHash: string): User {
    const normalized = name.normalize("NFC");
    const info = this.db
      .prepare("insert into users (name, name_key, password_hash, is_admin, created_at) values (?, ?, ?, 0, ?)")
      .run(normalized, nameKeyOf(normalized), passwordHash, this.now());
    return { id: Number(info.lastInsertRowid), name: normalized, isAdmin: this.isAdmin(normalized) };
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
      return { id, name: normalized, isAdmin: this.isAdmin(normalized) };
    })();
  }

  async authenticate(name: string, password: string): Promise<User | null> {
    const row = this.db.prepare("select * from users where name_key = ? and disabled_at is null").get(nameKeyOf(name)) as
      | UserRow
      | undefined;
    if (!row) {
      // Mesmo custo de uma senha errada: não revela se o nome existe.
      this.dummyHash ??= hashPassword(randomSecret());
      await verifyPassword(password, await this.dummyHash);
      return null;
    }
    return (await verifyPassword(password, row.password_hash)) ? this.toUser(row) : null;
  }

  disable(id: number): void {
    this.db.prepare("update users set disabled_at = coalesce(disabled_at, ?), desk_id = null where id = ?").run(this.now(), id);
  }

  isActive(id: number): boolean {
    return this.byId(id) !== null;
  }
}
