import { z } from "zod";

/** O CI de um PR (#120): algum teste falhou, algum ainda roda, ou todos passaram. */
export const PrCi = z.enum(["running", "passed", "failed"]);
export type PrCi = z.infer<typeof PrCi>;

/** Como o CI inteiro acabou (#120). "cancelled": nada falhou, mas houve teste cancelado. */
export type CiEnd = "passed" | "failed" | "cancelled";

const PR_URL = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})\/pull\/([1-9]\d{0,9})$/;

/** O repositório e o número de um link de PR do GitHub; null em qualquer outro link (ele abre no navegador e vai ao `gh`). */
export function parsePrUrl(url: string): { repo: string; number: number } | null {
  const match = PR_URL.exec(url);
  if (!match || match[2] === "." || match[2] === "..") return null;
  return { repo: `${match[1]}/${match[2]}`, number: Number(match[3]) };
}

/** O `gh` deste computador: pronto, não instalado, ou instalado sem conta do GitHub. */
export type GhState = "ready" | "missing" | "noLogin";

/** O PR aberto por um agente, como os colegas o veem quando o dono deixa (#120): sem o título. */
export const PullRequest = z.object({
  number: z.number().int().min(1),
  url: z.string().max(200),
  /** null: o repositório não tem CI, ou ele ainda não começou. */
  ci: PrCi.nullable(),
  draft: z.boolean(),
}).refine((pr) => parsePrUrl(pr.url)?.number === pr.number, "o link não é deste PR");
export type PullRequest = z.infer<typeof PullRequest>;

/** O mesmo PR para o dono, lido pelo app dele. */
export interface LocalPullRequest extends PullRequest {
  title: string;
  /** O commit mostrado: juntar só vale para ele. */
  head: string;
}

export const samePr = (a: PullRequest | null, b: PullRequest | null): boolean =>
  a === b || (a !== null && b !== null && a.url === b.url && a.ci === b.ci && a.draft === b.draft);

/**
 * O que houve ao juntar ou aprovar. "queued": o GitHub aceitou, mas ainda não juntou (fila de merge). "changed": o PR não é
 * mais o que a pessoa viu. `detail`: o que o `gh` respondeu.
 */
export type PrActionResult = { ok: true; outcome: "merged" | "queued" | "approved" } | { ok: false; reason: "noGh" | "changed" | "failed"; detail?: string };
