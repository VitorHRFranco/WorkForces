import type { Db } from "../db.js";
import type { Person } from "../realtime/world.js";

export class DeskStore {
  constructor(private readonly db: Db) {}

  /**
   * Mesa da pessoa. Na primeira vez (ou se a mesa dela saiu do mapa), recebe a primeira livre na ordem do
   * mapa; sem mesa livre, fica sem mesa (null). `changed` diz se a mesa gravada mudou.
   */
  ensure(userId: number, deskIds: readonly string[]): { deskId: string | null; changed: boolean } {
    return this.db.transaction(() => {
      const row = this.db.prepare("select desk_id, disabled_at from users where id = ?").get(userId) as
        | { desk_id: string | null; disabled_at: number | null }
        | undefined;
      if (!row || row.disabled_at !== null) return { deskId: null, changed: false };
      const current = row.desk_id;
      if (current !== null && deskIds.includes(current)) return { deskId: current, changed: false };
      const taken = new Set((this.db.prepare("select desk_id from users where desk_id is not null").all() as { desk_id: string }[]).map((r) => r.desk_id));
      const free = deskIds.find((id) => !taken.has(id)) ?? null;
      if (free === current) return { deskId: current, changed: false };
      this.db.prepare("update users set desk_id = ? where id = ?").run(free, userId);
      return { deskId: free, changed: true };
    }).immediate();
  }

  /**
   * Trocar de mesa (#63): fica com `deskId` se ela existe no mapa (`deskIds`) e nenhuma outra conta ativa a tem; a antiga
   * fica livre. Numa transação `immediate`, com o índice único de `desk_id` de garantia: de duas pessoas que pedem a
   * mesma mesa ao mesmo tempo, só uma fica.
   */
  claim(userId: number, deskId: string, deskIds: readonly string[]): "ok" | "same" | "taken" | "unknown" {
    if (!deskIds.includes(deskId)) return "unknown";
    return this.db.transaction((): "ok" | "same" | "taken" => {
      const row = this.db.prepare("select desk_id from users where id = ?").get(userId) as { desk_id: string | null } | undefined;
      if (row?.desk_id === deskId) return "same";
      const owner = this.db.prepare("select id from users where desk_id = ? and disabled_at is null").get(deskId) as { id: number } | undefined;
      if (owner) return "taken";
      this.db.prepare("update users set desk_id = ? where id = ?").run(deskId, userId);
      return "ok";
    }).immediate();
  }

  /**
   * Ao subir, o mapa pode ser outro (#126): quem tinha uma mesa que não existe mais passa para a primeira livre, sem precisar
   * escolher. Se há mais gente com mesa do que mesas, não muda nada.
   */
  fit(deskIds: readonly string[]): { ok: true; moved: number } | { ok: false; people: number; desks: number } {
    return this.db.transaction(() => {
      // "mesa-10" vem depois de "mesa-9".
      const seated = this.db.prepare("select id, desk_id from users where desk_id is not null order by length(desk_id), desk_id").all() as { id: number; desk_id: string }[];
      if (seated.length > deskIds.length) return { ok: false as const, people: seated.length, desks: deskIds.length };
      const lost = seated.filter((row) => !deskIds.includes(row.desk_id));
      const taken = new Set(seated.map((row) => row.desk_id));
      const free = deskIds.filter((id) => !taken.has(id));
      const move = this.db.prepare("update users set desk_id = ? where id = ?");
      for (const [i, row] of lost.entries()) move.run(free[i], row.id);
      return { ok: true as const, moved: lost.length };
    }).immediate();
  }

  /** Dono de cada mesa, entre as contas ativas. */
  owners(): Map<string, Person> {
    const rows = this.db.prepare("select id, name, desk_id from users where desk_id is not null and disabled_at is null").all() as {
      id: number;
      name: string;
      desk_id: string;
    }[];
    return new Map(rows.map((row) => [row.desk_id, { id: row.id, name: row.name }]));
  }

  /** Quem fechou a mesa, entre as contas ativas. */
  closedOwners(): Set<number> {
    const rows = this.db.prepare("select id from users where desk_closed = 1 and disabled_at is null").all() as { id: number }[];
    return new Set(rows.map((row) => row.id));
  }

  /** A pessoa fica sem mesa (expulsa por um admin, #71): a mesa fica livre para quem chegar. */
  release(userId: number): void {
    this.db.prepare("update users set desk_id = null where id = ?").run(userId);
  }

  setClosed(userId: number, closed: boolean): void {
    this.db.prepare("update users set desk_closed = ? where id = ?").run(closed ? 1 : 0, userId);
  }
}
