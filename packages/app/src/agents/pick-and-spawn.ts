import { AiId, type PickOutcome, type SpawnError, type SpawnOutcome } from "@workforces/protocol";
import type { FolderStore } from "./folders.js";
import type { SpawnOffice } from "./launcher.js";

export interface PickDeps {
  /** O escritório aberto agora (null: nenhum). Lido antes e depois do seletor. */
  office: () => SpawnOffice | null;
  /** O seletor nativo de pastas, começando em `defaultPath`; null = a pessoa cancelou. */
  pick: (defaultPath: string | undefined) => Promise<string | null>;
  folders: Pick<FolderStore, "register" | "lastUsedPath">;
  /** Há agente aberto naquela pasta (o limite de 50 não a esquece). */
  inUse: (path: string) => boolean;
  spawn: (alias: string, ai: AiId, office: SpawnOffice) => Promise<SpawnOutcome>;
  now: () => number;
  /** As recusas que não dependem da pasta (plataforma, o intervalo entre agentes, a IA não instalada): vêm antes do seletor, para não abri-lo à toa. */
  canSpawn: (ai: AiId) => Promise<SpawnError | null>;
}

/**
 * "Chamar agente" numa ida só (spec 12): confere o escritório, abre o seletor de pastas, registra a pasta escolhida e abre o agente
 * por ela. O caminho nunca sai do processo principal: a página só recebe o resultado e o apelido. Uma chamada por vez, do pedido
 * até o agente abrir: um segundo clique com o seletor aberto é recusado sem abrir outro.
 */
export function makePickAndSpawn(deps: PickDeps): (ai: unknown) => Promise<PickOutcome> {
  let busy = false;
  return async (asked) => {
    // Só uma IA conhecida abre o seletor; um caminho ou qualquer outra coisa vinda da página é recusado antes de tudo.
    const parsed = AiId.safeParse(asked);
    if (!parsed.success) throw new Error("argumento inválido");
    const ai = parsed.data;
    if (busy) return { status: "error", error: "rate-limited" };
    busy = true;
    try {
      if (deps.office() === null) return { status: "error", error: "no-office" };
      const blocked = await deps.canSpawn(ai);
      if (blocked !== null) return { status: "error", error: blocked };
      const path = await deps.pick(deps.folders.lastUsedPath());
      if (path === null) return { status: "cancelled" };
      // A pessoa pode ter saído do escritório com o seletor aberto: o agente iria para o escritório errado, ou nenhum.
      const office = deps.office();
      if (office === null) return { status: "error", error: "no-office" };
      const registered = deps.folders.register(path, deps.inUse, deps.now());
      if (!registered.ok) return { status: "folder-error", message: registered.error };
      const outcome = await deps.spawn(registered.alias, ai, office);
      return outcome.ok ? { status: "opened", alias: registered.alias } : { status: "error", error: outcome.error };
    } finally {
      busy = false;
    }
  };
}
