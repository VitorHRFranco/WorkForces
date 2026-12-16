import { execFile } from "node:child_process";
import { win32 } from "node:path";

/**
 * A permissão do Firewall do Windows ao hospedar (#50). O Windows só pergunta uma vez por programa: quem nega ganha regras de
 * bloqueio e nunca mais vê a pergunta. Por isso o app confere a regra a cada "hospedar" e, enquanto o `node.exe` do escritório
 * não estiver liberado, pede de novo, com o pedido de administrador do Windows. Negar não impede nada: o escritório liga igual.
 */
export type FirewallState = "allowed" | "needed" | "unknown";

/** Só no Windows e no app instalado (em desenvolvimento o Node é o do sistema), e nunca com `WF_NO_FIREWALL_PROMPT` (testes). */
export function shouldAskFirewall(o: { platform: NodeJS.Platform; packaged: boolean; env: NodeJS.ProcessEnv }): boolean {
  return o.platform === "win32" && o.packaged && !o.env.WF_NO_FIREWALL_PROMPT;
}

/**
 * Lê as regras sem precisar de administrador. Liberado: em cada tipo de rede em uso com o firewall ligado, há uma regra de
 * entrada que permite o programa em qualquer porta TCP e nenhuma que o bloqueie (no Windows, bloquear vence permitir).
 */
export const CHECK_SCRIPT = `
$ErrorActionPreference = 'Stop'
$exe = $env:WF_FIREWALL_EXE
$policy = New-Object -ComObject HNetCfg.FwPolicy2
$rules = @($policy.Rules | Where-Object {
  $_.Enabled -and $_.Direction -eq 1 -and ($_.Protocol -eq 6 -or $_.Protocol -eq 256) -and $_.ApplicationName -and
  [Environment]::ExpandEnvironmentVariables($_.ApplicationName) -eq $exe
})
$state = 'allowed'
foreach ($bit in 1, 2, 4) {
  if (-not ($policy.CurrentProfileTypes -band $bit) -or -not $policy.FirewallEnabled($bit)) { continue }
  $here = @($rules | Where-Object { $_.Profiles -band $bit })
  $block = @($here | Where-Object { $_.Action -eq 0 })
  $allow = @($here | Where-Object { $_.Action -eq 1 -and (-not $_.LocalPorts -or $_.LocalPorts -eq '*') })
  if ($block.Count -gt 0 -or $allow.Count -eq 0) { $state = 'needed' }
}
Write-Output $state
`;

/**
 * O que roda como administrador: tira os bloqueios deste programa (e a nossa regra antiga) e cria a que permite. Só mexe em
 * regras de entrada deste caminho exato: outros `node.exe` da máquina ficam como estão. Sem aspas duplas: vai entre elas.
 */
export function grantScript(node: string): string {
  const exe = win32.normalize(node).replaceAll("'", "''");
  return [
    "$ErrorActionPreference = 'Stop'",
    `$exe = '${exe}'`,
    "Get-NetFirewallApplicationFilter | Where-Object { [Environment]::ExpandEnvironmentVariables([string]$_.Program) -eq $exe } | Get-NetFirewallRule | Where-Object { $_.Direction -eq 'Inbound' -and ($_.Action -eq 'Block' -or $_.DisplayName -eq 'WorkForces') } | Remove-NetFirewallRule",
    "New-NetFirewallRule -DisplayName 'WorkForces' -Direction Inbound -Action Allow -Protocol TCP -Profile Any -Program $exe | Out-Null",
  ].join("; ");
}

/** Abre o pedido de administrador e espera; negar (ou deixar vencer) faz o Start-Process falhar. */
const ELEVATE_SCRIPT = `
try {
  $p = Start-Process -FilePath $env:WF_FIREWALL_SHELL -ArgumentList $env:WF_FIREWALL_ARGS -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop
  exit $p.ExitCode
} catch { exit 3 }
`;

export type RunResult = { code: number | null; stdout: string };
export type RunPowerShell = (script: string, env: Record<string, string>, timeoutMs: number) => Promise<RunResult>;

const shellPath = (): string => win32.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

/** Nunca rejeita: erro ou prazo vencido dão `code: null`. */
export const runPowerShell: RunPowerShell = (script, extra, timeoutMs) =>
  new Promise((resolve) => {
    const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
    // Aberto a partir do PowerShell 7, o caminho de módulos dele quebra os do Windows PowerShell.
    for (const key of Object.keys(env)) if (key.toLowerCase() === "psmodulepath") delete env[key];
    execFile(shellPath(), ["-NoProfile", "-NonInteractive", "-Command", script], { env, timeout: timeoutMs, windowsHide: true }, (error, stdout) => {
      resolve({ code: error === null ? 0 : typeof error.code === "number" ? error.code : null, stdout });
    });
  });

const CHECK_TIMEOUT_MS = 15_000;
/** O pedido do Windows vence sozinho em uns 2 minutos; a folga é para criar a regra. */
const GRANT_TIMEOUT_MS = 180_000;

export async function firewallState(node: string, run: RunPowerShell = runPowerShell): Promise<FirewallState> {
  const { code, stdout } = await run(CHECK_SCRIPT, { WF_FIREWALL_EXE: win32.normalize(node) }, CHECK_TIMEOUT_MS);
  const answer = stdout.trim();
  return code === 0 && (answer === "allowed" || answer === "needed") ? answer : "unknown";
}

export type FirewallOutcome = "already" | "granted" | "denied" | "unknown";

/** Confere e, se preciso, pede. Nunca rejeita: quem hospeda segue com qualquer resposta. */
export async function ensureFirewall(node: string, run: RunPowerShell = runPowerShell): Promise<FirewallOutcome> {
  const state = await firewallState(node, run);
  if (state === "allowed") return "already";
  // Sem conseguir ler, não pede: seria um pedido de administrador a cada vez, mesmo já liberado.
  if (state === "unknown") return "unknown";
  const args = `-NoProfile -NonInteractive -WindowStyle Hidden -Command "${grantScript(node)}"`;
  const { code } = await run(ELEVATE_SCRIPT, { WF_FIREWALL_SHELL: shellPath(), WF_FIREWALL_ARGS: args }, GRANT_TIMEOUT_MS);
  return code === 0 ? "granted" : "denied";
}
