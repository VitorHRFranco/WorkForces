/**
 * Janelas quietas (#79): nos testes locais (e2e e capturas), as janelas abrem no monitor secundário e sem ativar, para não
 * tirar o foco de quem está usando o PC. Só o e2e fora do CI liga a variável; o app normal não muda.
 */
import { appendFileSync } from "node:fs";

export const QUIET_WINDOWS_ENV = "WF_QUIET_WINDOWS";
/** O arquivo em que o e2e quer os títulos das janelas de agente abertas, para fechá-las pelo nome exato depois. */
export const QUIET_WINDOWS_LOG_ENV = "WF_QUIET_WINDOWS_LOG";

export function quietWindows(env: Record<string, string | undefined>): boolean {
  return env[QUIET_WINDOWS_ENV] === "1";
}

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A área de trabalho do primeiro monitor que não é o principal; sem um, null. */
export function secondaryArea(displays: readonly { id: number; workArea: Area }[], primaryId: number): Area | null {
  const other = displays.find((display) => display.id !== primaryId);
  return other ? { ...other.workArea } : null;
}

/** Anota cada título, um por linha, no arquivo do e2e; sem o arquivo, nada. */
export function quietRecorder(env: Record<string, string | undefined>): ((title: string) => void) | undefined {
  const file = env[QUIET_WINDOWS_LOG_ENV];
  if (!file) return undefined;
  return (title) => appendFileSync(file, `${title}\n`);
}
