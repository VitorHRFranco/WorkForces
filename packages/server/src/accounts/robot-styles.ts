import { parseRobotStyle, robotStyleKey, type RobotStyle } from "@workforces/protocol";
import type { Db } from "../db.js";

/** O texto gravado como estilo do robô, se ele ainda vale (um app mais novo pode ter gravado algo que este não conhece). */
function parse(text: string | null): RobotStyle | null {
  if (!text) return null;
  try {
    return parseRobotStyle(JSON.parse(text));
  } catch {
    return null;
  }
}

/** O estilo do robô de cada conta (#75): JSON validado na coluna `users.robot_style`, como o estilo da mesa. */
export class RobotStyleStore {
  constructor(private readonly db: Db) {}

  /** O estilo gravado; null se a pessoa nunca escolheu ou se o gravado deixou de valer. */
  get(userId: number): RobotStyle | null {
    const row = this.db.prepare("select robot_style from users where id = ?").get(userId) as { robot_style: string | null } | undefined;
    return parse(row?.robot_style ?? null);
  }

  set(userId: number, style: RobotStyle): void {
    this.db.prepare("update users set robot_style = ? where id = ?").run(robotStyleKey(style), userId);
  }

  /** O estilo de cada conta que tem um que vale, desativadas incluídas (desbanir não avisa o escritório; conta desativada não tem mesa). */
  all(): Map<number, RobotStyle> {
    const rows = this.db.prepare("select id, robot_style from users where robot_style is not null").all() as {
      id: number;
      robot_style: string;
    }[];
    const styles = new Map<number, RobotStyle>();
    for (const row of rows) {
      const style = parse(row.robot_style);
      if (style) styles.set(row.id, style);
    }
    return styles;
  }
}
