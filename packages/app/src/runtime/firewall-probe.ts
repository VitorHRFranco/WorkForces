import { spawn } from "node:child_process";

/**
 * Pede a permissão do Firewall do Windows já na primeira abertura (#40): quem hospeda usa este `node.exe`, e o Windows grava a
 * permissão para o caminho dele. Só no Windows, só no app instalado, e nunca com `WF_NO_FIREWALL_PROMPT` (testes); uma vez por
 * caminho (uma versão nova do Node tem caminho novo e pede de novo).
 */
export function shouldProbeFirewall(o: { platform: NodeJS.Platform; packaged: boolean; env: NodeJS.ProcessEnv; askedFor: string | null; node: string }): boolean {
  return o.platform === "win32" && o.packaged && !o.env.WF_NO_FIREWALL_PROMPT && o.askedFor !== o.node;
}

/** Ouve em todas as redes por um instante (é isso que faz o Windows perguntar) e sai. */
const PROBE_SCRIPT = "const s=require('net').createServer();s.on('error',()=>process.exit(2));s.listen(0,'0.0.0.0',()=>setTimeout(()=>s.close(()=>process.exit(0)),1500));";

/** Roda o Node do app com o script; `true` se ele saiu bem. Nunca rejeita: erro, saída ruim ou prazo vencido dão `false`. */
export function probeFirewall(node: string, spawnImpl: typeof spawn = spawn, timeoutMs = 5000): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawnImpl(node, ["-e", PROBE_SCRIPT], { windowsHide: true, stdio: "ignore" });
    } catch {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      child.kill();
      finish(false);
    }, timeoutMs);
    child.once("error", () => finish(false));
    child.once("exit", (code) => finish(code === 0));
  });
}
