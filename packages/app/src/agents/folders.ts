import { copyFileSync, readFileSync, statSync } from "node:fs";
import { basename, isAbsolute, resolve } from "node:path";
import { z } from "zod";
import { ALIAS_PATTERN, MAX_ALIASES, type FolderInfo } from "@workforces/protocol";
import { writeFileAtomic } from "../atomic-write.js";
import { tr } from "../i18n.js";

export interface FolderEntry {
  alias: string;
  path: string;
  /** Quando foi escolhida pela última vez (ms); arquivos de versões anteriores não têm. */
  usedAt?: number;
}

/** O `agents.json`: as pastas liberadas para "Chamar agente" e os padrões extras de máscara (editados à mão). */
const AgentsFile = z.object({
  version: z.literal(1),
  folders: z.array(z.object({ alias: z.string(), path: z.string(), usedAt: z.number().optional() })),
  secretPatterns: z.array(z.string()).default([]),
});

/** Limites do `LocalStart` do canal local: acima disso todo `start` falharia. */
const MAX_PATTERNS = 50;
const MAX_PATTERN_LENGTH = 500;

const SAVE_FAILED = (): string => tr("app.folders.saveFailed");

/** Caminho comparável: absoluto e, no Windows, sem diferenciar maiúsculas. */
export function folderKey(path: string, platform: NodeJS.Platform): string {
  return platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
}

const ALIAS_MAX = 32;
const ALL_IN_USE = (): string => tr("app.folders.allInUse", { max: MAX_ALIASES });

/**
 * O apelido a partir do nome da pasta, sempre dentro do `ALIAS_PATTERN`: sem acentos, minúsculas, o resto vira hífen, sem hífen
 * nas pontas, até 32 caracteres; se não sobrar nada (só símbolos), "pasta".
 */
export function aliasFromFolderName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, ALIAS_MAX)
    .replace(/-+$/, "");
  return slug === "" ? "pasta" : slug;
}

/** `base` com o sufixo, cortando a base para o total caber nos 32. */
function withSuffix(base: string, n: number): string {
  const suffix = `-${n}`;
  return `${base.slice(0, ALIAS_MAX - suffix.length).replace(/-+$/, "")}${suffix}`;
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Mantém só as entradas que cumprem as regras do `add` (o arquivo é editável à mão); registra as que saíram. */
function validEntries(entries: FolderEntry[], log: (message: string) => void): FolderEntry[] {
  const kept: FolderEntry[] = [];
  for (const entry of entries) {
    let why: string | null = null;
    if (!ALIAS_PATTERN.test(entry.alias)) why = "apelido inválido";
    else if (!isAbsolute(entry.path)) why = "caminho não é absoluto";
    else if (process.platform === "win32" && entry.path.includes(";")) why = "caminho com ;";
    else if (kept.some((other) => other.alias === entry.alias)) why = "apelido repetido";
    else if (kept.some((other) => folderKey(other.path, process.platform) === folderKey(entry.path, process.platform))) why = "pasta repetida";
    else if (kept.length >= MAX_ALIASES) why = `passa de ${MAX_ALIASES} pastas`;
    if (why === null) kept.push(entry);
    else log(`agents.json: pasta ${JSON.stringify(entry.alias)} ignorada (${why})`);
  }
  return kept;
}

/** As pastas que o app pode abrir para um agente. Valem para o computador inteiro, não por escritório. */
export class FolderStore {
  private constructor(
    private readonly file: string,
    private folders: FolderEntry[],
    private readonly patterns: string[],
    private readonly log: (message: string) => void,
    /** O arquivo existe mas não pôde ser lido: nesta execução nada é gravado por cima dele. */
    private readonly readOnly = false,
  ) {}

  static load(file: string, log: (message: string) => void = () => {}): FolderStore {
    let raw: string;
    try {
      raw = readFileSync(file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return new FolderStore(file, [], [], log);
      FolderStore.keepBadCopy(file, `não consegui ler o agents.json (${err instanceof Error ? err.message : String(err)})`, log, "a lista fica só na memória até fechar o app");
      return new FolderStore(file, [], [], log, true);
    }
    try {
      const data = AgentsFile.parse(JSON.parse(raw));
      const folders = validEntries(data.folders, log);
      const patterns = data.secretPatterns.filter((pattern) => pattern.length <= MAX_PATTERN_LENGTH).slice(0, MAX_PATTERNS);
      if (patterns.length < data.secretPatterns.length) {
        log(`agents.json: ${data.secretPatterns.length - patterns.length} padrões de máscara ignorados (no máximo ${MAX_PATTERNS}, de até ${MAX_PATTERN_LENGTH} caracteres)`);
      }
      return new FolderStore(file, folders, patterns, log);
    } catch (err) {
      FolderStore.keepBadCopy(file, `agents.json ilegível (${err instanceof Error ? err.message : String(err)})`, log, "recomeçando vazio");
      return new FolderStore(file, [], [], log);
    }
  }

  private static keepBadCopy(file: string, reason: string, log: (message: string) => void, outcome: string): void {
    const copy = `${file}.bad`;
    try {
      copyFileSync(file, copy);
    } catch {
      log(`${reason}; ${outcome}`);
      return;
    }
    log(`${reason}; copiado para ${copy} e ${outcome}`);
  }

  list(): FolderInfo[] {
    return this.folders.map((folder) => ({ ...folder, exists: isDirectory(folder.path) }));
  }

  find(alias: string): FolderEntry | null {
    const found = this.folders.find((folder) => folder.alias === alias);
    return found ? { ...found } : null;
  }

  /**
   * Registra a pasta escolhida no seletor nativo e devolve o apelido dela. A pasta já registrada (mesmo caminho) fica com o apelido
   * que tem e só atualiza `usedAt`. Uma nova ganha o nome da pasta como apelido (nome-2, nome-3… se já existir para outro caminho).
   * Com o limite cheio, esquece a pasta usada há mais tempo que não tem agente aberto (`inUse`); se todas têm, recusa.
   */
  register(path: string, inUse: (path: string) => boolean, now: number, platform: NodeJS.Platform = process.platform): { ok: true; alias: string } | { ok: false; error: string } {
    const full = resolve(path);
    // A recusa vai para a página, que nunca recebe um caminho (spec 12): o caminho fica só no registro do app.
    if (!isDirectory(full)) {
      this.log(`pasta escolhida não é uma pasta: ${full}`);
      return { ok: false, error: tr("app.folders.unusable") };
    }
    // O Windows Terminal usa ";" para separar comandos: a janela não abriria nessa pasta. No Linux o ; não atrapalha (#16).
    if (platform === "win32" && full.includes(";")) return { ok: false, error: tr("app.folders.semicolon") };
    const before = this.folders;
    const key = folderKey(full, platform);
    const same = before.find((folder) => folderKey(folder.path, platform) === key);
    let alias: string;
    if (same) {
      alias = same.alias;
      this.folders = before.map((folder) => (folder === same ? { ...folder, usedAt: now } : folder));
    } else {
      let kept = before;
      if (kept.length >= MAX_ALIASES) {
        const free = kept.filter((folder) => !inUse(folder.path));
        if (free.length === 0) return { ok: false, error: ALL_IN_USE() };
        const oldest = free.reduce((a, b) => ((b.usedAt ?? 0) < (a.usedAt ?? 0) ? b : a));
        kept = kept.filter((folder) => folder !== oldest);
      }
      const base = aliasFromFolderName(basename(full));
      alias = base;
      for (let n = 2; kept.some((folder) => folder.alias === alias); n++) alias = withSuffix(base, n);
      this.folders = [...kept, { alias, path: full, usedAt: now }];
    }
    if (!this.persist()) {
      this.folders = before;
      return { ok: false, error: SAVE_FAILED() };
    }
    return { ok: true, alias };
  }

  /** A pasta escolhida por último que ainda existe (o seletor abre nela); undefined se nenhuma tem `usedAt`. */
  lastUsedPath(): string | undefined {
    return [...this.folders]
      .filter((folder) => folder.usedAt !== undefined)
      .sort((a, b) => b.usedAt! - a.usedAt!)
      .find((folder) => isDirectory(folder.path))?.path;
  }

  /** Padrões extras de máscara, escritos à mão no arquivo. */
  secretPatterns(): string[] {
    return [...this.patterns];
  }

  /** false se não gravou (o erro vai para o registro). */
  private persist(): boolean {
    if (this.readOnly) return true;
    try {
      writeFileAtomic(this.file, JSON.stringify({ version: 1, folders: this.folders, secretPatterns: this.patterns }, null, 2));
      return true;
    } catch (err) {
      this.log(`não consegui gravar o agents.json (${err instanceof Error ? err.message : String(err)})`);
      return false;
    }
  }
}
