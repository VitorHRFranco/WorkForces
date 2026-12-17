import { mainLog, withReason } from "../log/main-log.js";

const HKEY_CURRENT_USER = 0x80000001;
const HKEY_LOCAL_MACHINE = 0x80000002;
/** Só texto; um valor com %VARIÁVEL% já vem expandido. */
const RRF_RT_REG_SZ = 0x2;
/** O maior valor de uma variável de ambiente no Windows, em caracteres. */
const MAX_CHARS = 32_767;

type ReadPath = () => (string | null)[];
let loaded: Promise<ReadPath> | null = null;

async function load(): Promise<ReadPath> {
  const { default: koffi } = await import("koffi");
  const RegGetValueW = koffi
    .load("advapi32.dll")
    .func("int32_t __stdcall RegGetValueW(uintptr_t hkey, str16 subKey, str16 value, uint32_t flags, void *type, _Out_ uint16_t *data, _Inout_ uint32_t *size)");
  const read = (root: number, key: string): string | null => {
    const data = Buffer.alloc(MAX_CHARS * 2);
    const size = new Uint32Array([data.length]);
    if ((RegGetValueW(root, key, "Path", RRF_RT_REG_SZ, null, data, size) as number) !== 0) return null;
    return data.toString("utf16le", 0, size[0]!).replace(/\0+$/, "");
  };
  return () => [read(HKEY_LOCAL_MACHINE, "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"), read(HKEY_CURRENT_USER, "Environment")];
}

/** As pastas de `current` e, no fim, as que o sistema tem e ele não. */
export function mergePath(current: string, system: readonly (string | null)[]): string {
  const same = (dir: string) => dir.trim().replace(/[\\/]+$/, "").toLowerCase();
  const dirs = current.split(";").filter(Boolean);
  const known = new Set(dirs.map(same));
  for (const dir of system.flatMap((path) => (path ?? "").split(";"))) {
    if (same(dir) === "" || known.has(same(dir))) continue;
    known.add(same(dir));
    dirs.push(dir);
  }
  return dirs.join(";");
}

/**
 * Um programa no Windows guarda o PATH de quando abriu. Relê o do sistema e acrescenta o que é novo, para achar (e abrir) uma
 * IA instalada com o app aberto, sem sair dele (#9). Melhor esforço: nunca rejeita.
 */
export async function refreshPath(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  try {
    loaded ??= load();
    env.PATH = mergePath(env.PATH ?? "", (await loaded)());
  } catch (error) {
    mainLog.warn("agentes", withReason("não consegui reler o PATH do sistema", error));
  }
}
