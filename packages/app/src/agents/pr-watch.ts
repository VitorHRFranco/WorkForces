import { samePr, type CiEnd, type LocalPullRequest } from "@workforces/protocol";
import type { PrRead, ReadPullRequest } from "./gh.js";

/**
 * De quanto em quanto tempo olhar de novo (#120): com o CI rodando ou logo depois de uma mudança, com PR aberto, sem PR, e para
 * confirmar que o CI acabou.
 */
export const PR_WAITS = { soon: 30_000, open: 120_000, none: 300_000, confirm: 10_000 };
/** Um pedido na hora (o agente terminou) nunca vem colado na leitura anterior. */
const GAP_MS = 5_000;
/** Falhas seguidas (sem rede, por exemplo) até deixar de mostrar o último estado lido. */
const FAILS_TO_FORGET = 3;

interface Folder {
  agents: Set<string>;
  /** undefined: ainda não leu. */
  pr: ReadPullRequest | null | undefined;
  /** O fim do CI ainda vai ser avisado. */
  ciAwaited: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  readAt: number;
  reading: boolean;
  /** Pediram outra leitura no meio desta. */
  again: boolean;
  fails: number;
}

/**
 * O fim do CI, uma vez só por CI. Vale na segunda leitura seguida com tudo terminado: entre um teste e o que depende dele, há uns
 * segundos em que nada roda. Um PR que já aparece com o CI terminado (o app abriu, ou a pasta trocou de ramo) não é novidade.
 */
function ciJustEnded(folder: Folder, before: ReadPullRequest | null, now: ReadPullRequest | null): CiEnd | null {
  if (!now) folder.ciAwaited = false;
  else if (before?.url !== now.url) folder.ciAwaited = now.end === null;
  else if (now.end === null || before.head !== now.head) folder.ciAwaited = true;
  else if (folder.ciAwaited && before.end !== null) {
    folder.ciAwaited = false;
    return now.end;
  }
  return null;
}

/** O PR de cada pasta em que há agente aberto: agentes na mesma pasta dividem a leitura. */
export class PrWatch {
  private readonly folders = new Map<string, Folder>();

  constructor(
    private readonly read: (folder: string) => Promise<PrRead>,
    private readonly onChange: (agentIds: string[], pr: LocalPullRequest | null) => void,
    private readonly onCiEnd: (agentIds: string[], pr: LocalPullRequest, end: CiEnd) => void,
    private readonly waits = PR_WAITS,
  ) {}

  add(agentId: string, path: string): void {
    this.remove(agentId);
    let folder = this.folders.get(path);
    if (!folder) {
      folder = { agents: new Set(), pr: undefined, ciAwaited: false, timer: null, readAt: Number.NEGATIVE_INFINITY, reading: false, again: false, fails: 0 };
      this.folders.set(path, folder);
      this.schedule(path, folder, 0);
    }
    folder.agents.add(agentId);
  }

  remove(agentId: string): void {
    for (const [path, folder] of this.folders) {
      if (!folder.agents.delete(agentId) || folder.agents.size > 0) continue;
      if (folder.timer) clearTimeout(folder.timer);
      this.folders.delete(path);
    }
  }

  of(agentId: string): LocalPullRequest | null | undefined {
    return this.find(agentId)?.[1].pr;
  }

  /** Olha agora: o agente acabou uma tarefa, ou o PR foi juntado. */
  refresh(agentId: string): void {
    const found = this.find(agentId);
    if (!found) return;
    const [path, folder] = found;
    if (folder.reading) folder.again = true;
    else this.schedule(path, folder, Math.max(0, folder.readAt + Math.min(GAP_MS, this.waits.soon) - Date.now()));
  }

  close(): void {
    for (const folder of this.folders.values()) if (folder.timer) clearTimeout(folder.timer);
    this.folders.clear();
  }

  private find(agentId: string): [string, Folder] | undefined {
    return [...this.folders].find(([, folder]) => folder.agents.has(agentId));
  }

  private schedule(path: string, folder: Folder, wait: number): void {
    if (folder.timer) clearTimeout(folder.timer);
    folder.timer = setTimeout(() => void this.check(path, folder), wait);
    folder.timer.unref?.();
  }

  private async check(path: string, folder: Folder): Promise<void> {
    folder.timer = null;
    folder.reading = true;
    const read = await this.read(path).catch((): PrRead => "error");
    folder.reading = false;
    folder.readAt = Date.now();
    if (this.folders.get(path) !== folder) return;
    folder.fails = read === "error" ? folder.fails + 1 : 0;
    const before = folder.pr ?? null;
    const now = read === "error" ? (folder.fails < FAILS_TO_FORGET ? before : null) : read === "none" ? null : read;
    const first = folder.pr === undefined;
    folder.pr = now;
    const changed = !samePr(before, now) || before?.head !== now?.head || before?.title !== now?.title;
    if (changed || first) this.onChange([...folder.agents], now);
    const end = read === "error" ? null : ciJustEnded(folder, before, now);
    if (now && end) this.onCiEnd([...folder.agents], now, end);
    const again = folder.again;
    folder.again = false;
    this.schedule(path, folder, again ? Math.min(GAP_MS, this.waits.soon) : this.waitFor(folder, changed));
  }

  private waitFor({ pr, ciAwaited }: Folder, changed: boolean): number {
    if (!pr) return this.waits.none;
    if (ciAwaited && pr.end !== null) return this.waits.confirm;
    // Um PR ou commit novo ainda não tem o CI de pé: olha logo de novo.
    return changed || (pr.ci !== null && pr.end === null) ? this.waits.soon : this.waits.open;
  }
}
