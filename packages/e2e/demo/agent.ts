import type { AgentTerminal } from "../test/support/office.js";

/** Só o texto, sem as sequências de cor e cursor do terminal. */
function plain(output: string): string {
  // eslint-disable-next-line no-control-regex
  return output.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "");
}

async function until(check: () => boolean, ms: number, what: string, agent?: AgentTerminal): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`o agente não chegou a ${what} em ${ms / 1000} s${agent ? `; a tela termina em:\n${plain(agent.output()).slice(-800)}` : ""}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * O Claude Code de verdade pronto para gravar, fora da gravação: responde "confiar nesta pasta" na primeira vez e limpa a
 * tela com /clear, para a tela de boas-vindas (que mostra a conta) nunca aparecer nos quadros.
 */
export async function agentReady(agent: AgentTerminal): Promise<void> {
  await until(() => agent.output().length > 0, 90_000, "abrir", agent);
  await idle(agent);
  // Na primeira vez numa pasta, ele pergunta se confia nela: "No, exit" vem marcado, e "Yes, I trust this folder" é o de baixo.
  if (/trust/i.test(plain(agent.output()))) {
    agent.write("\x1b[B");
    await new Promise((resolve) => setTimeout(resolve, 400));
    agent.write("\r");
    await idle(agent);
  }
  agent.write("/clear");
  await new Promise((resolve) => setTimeout(resolve, 600));
  agent.write("\r");
  await idle(agent);
  // Quem usa o modo automático (ou outro) por padrão: só nesta sessão, Shift+Tab até o modo normal, em que ler arquivos da
  // pasta não pede nada (no automático, a primeira pergunta abre um convite que trava a cena). Nada é salvo.
  for (let i = 0; i < 5 && /auto mode on|plan mode on|accept edits on|bypass/i.test(plain(agent.output()).slice(-300)); i++) {
    agent.write("\x1b[Z");
    await idle(agent, 1_500);
  }
}

/** Espera o agente parar de escrever no terminal por `quiet` ms (ele terminou a resposta). */
export async function idle(agent: AgentTerminal, quiet = 3_000, ms = 180_000): Promise<void> {
  let last = agent.output();
  let since = Date.now();
  await until(
    () => {
      const now = agent.output();
      if (now !== last) {
        last = now;
        since = Date.now();
      }
      return Date.now() - since >= quiet;
    },
    ms,
    "ficar quieto",
  );
}
