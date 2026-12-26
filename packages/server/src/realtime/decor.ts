import { DecorPiece, DecorPieces, checkDecor, decorContext, fitDecor, type DecorContext, type DecorState, type OfficeMap } from "@workforces/protocol";
import type { Db } from "../db.js";

/**
 * A decoração do escritório (#127): a lista de peças do mapa em uso, guardada por mapa (cada planta com cada visual tem a
 * sua), e a vez de quem está decorando, que fica só em memória. Uma lista só entra inteira, e só se todas as peças valem.
 */
export class Decor {
  private readonly rules: DecorContext;
  private saved: DecorState = { rev: 0, pieces: null };
  private holder: number | null = null;

  constructor(
    private readonly db: Db,
    /** O nome do arquivo do mapa. */
    private readonly mapName: string,
    map: OfficeMap,
    private readonly now: () => number,
    log: (message: string) => void,
  ) {
    this.rules = decorContext(map);
    const row = db.prepare("select data, rev from decor where map = ?").get(mapName) as { data: string; rev: number } | undefined;
    if (row) this.saved = { rev: row.rev, pieces: this.read(row.data, log) };
  }

  /** O que uma versão nova não aceita mais sai só daqui: o banco fica como estava até alguém salvar. */
  private read(data: string, log: (message: string) => void): DecorPiece[] | null {
    let list: unknown;
    try {
      list = JSON.parse(data);
    } catch {
      list = undefined;
    }
    if (list === null) return null;
    if (!Array.isArray(list)) {
      log("decoration: couldn't read it, using the original one");
      return null;
    }
    const known = list.flatMap((item) => DecorPiece.safeParse(item).data ?? []);
    const { pieces } = fitDecor(this.rules, known);
    const out = list.length - pieces.length;
    if (out > 0) log(`decoration: ${out} ${out === 1 ? "piece no longer fits and was" : "pieces no longer fit and were"} left out`);
    return pieces;
  }

  /** A decoração em uso; `pieces` null: as peças que vieram com a planta. */
  state(): DecorState {
    return this.saved;
  }

  /** Quem está decorando agora. */
  get turn(): number | null {
    return this.holder;
  }

  /** Pede a vez (ou a toma, com `take`). Devolve com quem ela ficou. */
  open(userId: number, take: boolean): number {
    if (this.holder === null || take) this.holder = userId;
    return this.holder;
  }

  /** Devolve a vez; false se ela não era da pessoa. */
  release(userId: number): boolean {
    if (this.holder !== userId) return false;
    this.holder = null;
    return true;
  }

  /** Guarda a lista (null: a original), que substitui a de número `rev`. A vez volta quando dá certo. */
  save(userId: number, rev: number, pieces: unknown): "saved" | "turn" | "rev" | "invalid" {
    if (this.holder !== userId) return "turn";
    if (rev !== this.saved.rev) return "rev";
    const list = DecorPieces.nullable().safeParse(pieces);
    if (!list.success || (list.data && checkDecor(this.rules, list.data))) return "invalid";
    const next = { rev: rev + 1, pieces: list.data };
    this.db
      .prepare("insert into decor (map, data, rev, updated_at) values (?, ?, ?, ?) on conflict (map) do update set data = excluded.data, rev = excluded.rev, updated_at = excluded.updated_at")
      .run(this.mapName, JSON.stringify(next.pieces), next.rev, this.now());
    this.saved = next;
    this.holder = null;
    return "saved";
  }
}
