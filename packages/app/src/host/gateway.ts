import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { isIPv4 } from "node:net";
import { join } from "node:path";

export interface Route {
  gateway: string;
  metric: number;
}

/** As rotas padrão do `route print -4 0.0.0.0`. O texto muda com o idioma do Windows; as linhas de números, não. */
export function parseWindowsRoutes(text: string): Route[] {
  return text.split(/\r?\n/).flatMap((line) => {
    // Destino, máscara, roteador, adaptador e métrica. As "rotas persistentes", embaixo, não têm o adaptador e ficam de fora.
    const [destination, mask, gateway = "", local = "", metric = "", ...rest] = line.trim().split(/\s+/);
    if (destination !== "0.0.0.0" || mask !== "0.0.0.0" || rest.length > 0) return [];
    return isIPv4(gateway) && isIPv4(local) && /^\d+$/.test(metric) ? [{ gateway, metric: Number(metric) }] : [];
  });
}

/** As rotas padrão do `/proc/net/route` (o roteador vem em hexadecimal, com os bytes ao contrário). */
export function parseLinuxRoutes(text: string): Route[] {
  return text.split("\n").flatMap((line) => {
    const [, destination, gateway = "", , , , metric = "", mask] = line.trim().split(/\s+/);
    if (destination !== "00000000" || mask !== "00000000" || !/^[0-9A-F]{8}$/i.test(gateway) || gateway === "00000000") return [];
    return [{ gateway: [...Buffer.from(gateway, "hex")].reverse().join("."), metric: Number(metric) }];
  });
}

/** O `route.exe` do próprio Windows, pelo caminho inteiro; responde em milissegundos, e um que trave é encerrado. */
const windowsRoutes = (): Promise<string> =>
  new Promise((resolve, reject) => {
    const exe = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "route.exe");
    execFile(exe, ["print", "-4", "0.0.0.0"], { timeout: 3_000, windowsHide: true }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });

/** O roteador da rota padrão de menor métrica que está numa rede deste computador (uma VPN pode ter a dela); null se não houver. */
export async function defaultGateway(deps: { isLocal(host: string): boolean; log(m: string): void }): Promise<string | null> {
  try {
    const routes = process.platform === "win32" ? parseWindowsRoutes(await windowsRoutes()) : parseLinuxRoutes(await readFile("/proc/net/route", "utf8"));
    return pickGateway(routes, deps.isLocal);
  } catch (error) {
    deps.log(`não consegui ler a rota padrão (${error instanceof Error ? error.message : String(error)})`);
    return null;
  }
}

export function pickGateway(routes: readonly Route[], isLocal: (host: string) => boolean): string | null {
  return [...routes].sort((a, b) => a.metric - b.metric).find((route) => isLocal(route.gateway))?.gateway ?? null;
}
