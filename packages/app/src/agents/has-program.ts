import { execFile } from "node:child_process";
import { AiId, type InstalledAis } from "@workforces/protocol";

const WHICH_TIMEOUT_MS = 10_000;
/** O código com que `workforces which <ia>` diz que não achou o programa. */
const NOT_FOUND = 127;

/**
 * Pergunta à ponte se o programa da IA está instalado: é ela que o abre, e a busca é a mesma. Só o "não achei" dela conta
 * como não; qualquer outra falha deixa o agente abrir, e a janela dele mostra o motivo.
 */
export function hasProgram(node: string, cliPath: string, ai: AiId): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(node, [cliPath, "which", ai], { windowsHide: true, timeout: WHICH_TIMEOUT_MS }, (error) => resolve(error?.code !== NOT_FOUND));
  });
}

/** Quais IAs este computador tem, para os botões do "Chamar agente". Sem Node não dá para saber: nenhuma conta como ausente. */
export async function installedAis(findNode: () => Promise<string | null>, has: (ai: AiId, node: string) => Promise<boolean>): Promise<InstalledAis> {
  const node = await findNode();
  const found = await Promise.all(AiId.options.map(async (ai) => [ai, node === null || (await has(ai, node))] as const));
  return Object.fromEntries(found) as InstalledAis;
}
