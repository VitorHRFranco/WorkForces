/** Tudo o que a janela de um agente precisa; as credenciais não entram aqui (vão pelo canal local). */
export interface AgentWindow {
  folder: string;
  title: string;
  node: string;
  agentId: string;
  channelId: string;
  /** Abre o `claude` com `--continue`: volta à última conversa da pasta. */
  resume: boolean;
}

/** Abre uma janela nova rodando `workforces claude` na pasta: o Windows Terminal no Windows, um terminal instalado no Linux. */
export interface Spawner {
  open(window: AgentWindow): Promise<void>;
}

export class SpawnFailure extends Error {
  constructor(
    readonly reason: "no-terminal" | "no-linux-terminal" | "spawn-failed",
    message: string,
  ) {
    super(message);
  }
}

/** O título único da janela: é por ele que o app a acha para minimizar (no Windows). */
export function windowTitle(alias: string, agentId: string): string {
  return `WorkForces · ${alias} · ${agentId.slice(0, 8)}`;
}
