import { deskStyleKey, parseDeskStyle, type DeskStyle } from "@workforces/protocol";
import type { Db } from "../db.js";

/** O texto gravado como estilo, se ele ainda vale (um app mais novo pode ter gravado uma cor que este não conhece). */
function parse(text: string | null): DeskStyle | null {
  if (!text) return null;
  try {
    return parseDeskStyle(JSON.parse(text));
  } catch {
    return null;
  }
}

/** O estilo da mesa de cada conta (#63): JSON validado na coluna `users.desk_style`, como a aparência. */
export class DeskStyleStore {
  constructor(private readonly db: Db) {}

  /** O estilo gravado; null se a pessoa nunca escolheu ou se o gravado deixou de valer. */
  get(userId: number): DeskStyle | null {
    const row = this.db.prepare("select desk_style from users where id = ?").get(userId) as { desk_style: string | null } | undefined;
    return parse(row?.desk_style ?? null);
  }

  set(userId: number, style: DeskStyle): void {
    this.db.prepare("update users set desk_style = ? where id = ?").run(deskStyleKey(style), userId);
  }

  /** O estilo de cada conta que tem um que vale, desativadas incluídas (desbanir não avisa o escritório; conta desativada não tem mesa). */
  all(): Map<number, DeskStyle> {
    const rows = this.db.prepare("select id, desk_style from users where desk_style is not null").all() as {
      id: number;
      desk_style: string;
    }[];
    const styles = new Map<number, DeskStyle>();
    for (const row of rows) {
      const style = parse(row.desk_style);
      if (style) styles.set(row.id, style);
    }
    return styles;
  }
}
