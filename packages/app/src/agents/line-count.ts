import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { copyFile, lstat, mkdir, open, readFile, rm, stat, utimes } from "node:fs/promises";
import { devNull } from "node:os";
import { join } from "node:path";
import { findProgram } from "./gh.js";

/** As linhas que entraram e saíram dos arquivos do projeto. */
export interface LineChange {
  added: number;
  removed: number;
}

export interface CountedPeriod {
  /** null: sem git, demorou demais, ou o branch mudou no meio. */
  change: LineChange | null;
  /** Outro agente trabalhava no mesmo projeto: o número é dos dois. */
  together: boolean;
}

/** Os arquivos do projeto num instante. */
interface Photo {
  top: string;
  tree: string;
  objects: string;
  /** O diário do HEAD, e até onde ele ia: o que vier depois diz se o branch mudou. */
  headLog: string;
  headLogSize: number;
  /** O commit de agora, só num repositório sem diário. */
  head: string | null;
  /** O que ficou de fora desta foto: sai também da conta. */
  skipped: ReadonlySet<string>;
}

interface Run {
  folder: string;
  photo: Promise<Photo | null>;
  /** Quem trabalhou ao mesmo tempo, em qualquer pasta. */
  others: Set<Run>;
}

/** As fotos de uma pasta: uma de cada vez. */
interface Folder {
  store: string;
  tail: Promise<unknown>;
  /** A foto pedida que ainda não começou: quem pedir agora fica com ela. */
  waiting: Promise<Photo | null> | null;
  /** A última foto pedida, pronta ou não: a do fim de um período serve de começo do seguinte. */
  last: { photo: Promise<Photo | null>; at: number } | null;
  users: number;
  sweep: NodeJS.Timeout | null;
}

export interface LineCounterDeps {
  git: () => string | null;
  /** Pasta só deste contador: apagada ao abrir e ao fechar. */
  dir: string;
  log(message: string): void;
  now?: () => number;
  timeoutMs?: number;
}

const TIMEOUT_MS = 10_000;
/** Quem volta a trabalhar antes disto aproveita a última foto; depois, os arquivos temporários da pasta são apagados. */
const REUSE_MS = 10_000;
/** Uma pasta em que o git demorou demais fica este tempo sem conta. */
const RETRY_MS = 60 * 60_000;
/** Acima disto, o git trata o arquivo como binário, e ele não entra na conta. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** Mudanças demais para copiar a cada período (um `node_modules` sem `.gitignore`, por exemplo): fica sem número. */
const MAX_FILES = 5_000;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_OUTPUT = 32 * 1024 * 1024;
/** Mexe no HEAD com trabalho deste período; o resto (trocar de branch, baixar, juntar, voltar atrás) traz linhas de fora. */
const OWN_COMMIT = /^(?:commit(?: \((?:amend|initial)\))?|revert):/;
const NOTHING: CountedPeriod = { change: null, together: false };

class TooSlow extends Error {}

export function findGit(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, isFile?: (path: string) => boolean): string | null {
  return findProgram("git", env, platform, isFile);
}

/** O ambiente sem o que apontaria o git para outro repositório; a configuração da pessoa continua valendo. */
function cleanEnv(config: Record<string, string>, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!/^GIT_/i.test(name) || /^GIT_CONFIG_(?:GLOBAL|SYSTEM|NOSYSTEM)$/i.test(name)) env[name] = value;
  }
  const entries = Object.entries(config);
  env.GIT_CONFIG_COUNT = String(entries.length);
  entries.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = key;
    env[`GIT_CONFIG_VALUE_${i}`] = value;
  });
  // Nada de travar o índice, nem de buscar na rede o que falta num clone parcial.
  return { ...env, GIT_OPTIONAL_LOCKS: "0", GIT_ALLOW_PROTOCOL: "none", LC_ALL: "C", ...extra };
}

/** Nada disto pode rodar ou gravar no repositório: ganchos, vigia de arquivos, índice dividido. */
const QUIET = {
  "core.hooksPath": devNull,
  "core.fsmonitor": "false",
  "core.splitIndex": "false",
  "core.safecrlf": "false",
  "core.bigFileThreshold": String(MAX_FILE_BYTES),
};

const parts = (out: string): string[] => out.split("\0").filter((part) => part !== "");

/**
 * Quantas linhas mudaram nos arquivos de um projeto enquanto um agente trabalhava (#172): uma foto no começo, outra no
 * fim, e a diferença. A foto é uma árvore do git feita com uma cópia do índice e uma pasta de objetos daqui: o repositório
 * da pessoa só é lido. (O git pode renovar a data de um objeto que já existe lá, como em qualquer `git add`.)
 */
export class LineCounter {
  private readonly folders = new Map<string, Folder>();
  private readonly runs = new Map<string, Run>();
  /** As pastas em que o git demorou demais, e quando. */
  private readonly slow = new Map<string, number>();
  private readonly abort = new AbortController();
  private readonly now: () => number;

  constructor(private readonly deps: LineCounterDeps) {
    this.now = deps.now ?? Date.now;
    this.wipe();
    mkdirSync(deps.dir, { recursive: true });
  }

  /** O agente começou a trabalhar. Termina quando a foto do começo está pronta. */
  async start(agentId: string, folder: string): Promise<void> {
    if (this.abort.signal.aborted || this.isSlow(folder) || this.runs.has(agentId)) return;
    const last = this.folders.get(folder)?.last;
    const run: Run = {
      folder,
      photo: last && this.now() - last.at < REUSE_MS ? last.photo : this.take(folder),
      others: new Set(this.runs.values()),
    };
    for (const other of run.others) other.others.add(run);
    this.hold(folder);
    this.runs.set(agentId, run);
    await run.photo;
  }

  /** O agente parou: a conta do período. */
  async end(agentId: string): Promise<CountedPeriod> {
    const run = this.runs.get(agentId);
    if (!run) return NOTHING;
    this.runs.delete(agentId);
    const { folder } = run;
    try {
      // Pedida já, sem esperar a do começo: se o agente voltar logo, é desta que o próximo período parte.
      const taken = this.take(folder);
      const from = await run.photo;
      const to = await taken;
      if (!from || !to || from.top !== to.top) return NOTHING;
      const change = (await this.sameLine(from, to)) ? await this.compare(folder, from, to) : null;
      const others = await Promise.all([...run.others].map((other) => other.photo));
      return { change, together: change !== null && others.some((other) => other?.top === to.top) };
    } finally {
      this.release(run);
    }
  }

  close(): void {
    this.abort.abort();
    for (const folder of this.folders.values()) if (folder.sweep) clearTimeout(folder.sweep);
    this.folders.clear();
    this.runs.clear();
    this.wipe();
  }

  /** Um git interrompido ainda pode segurar um arquivo: o que sobrar sai na próxima abertura. */
  private wipe(): void {
    try {
      rmSync(this.deps.dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Só espaço em disco.
    }
  }

  private entry(folder: string): Folder {
    let entry = this.folders.get(folder);
    if (!entry) {
      entry = { store: join(this.deps.dir, randomUUID()), tail: Promise.resolve(), waiting: null, last: null, users: 0, sweep: null };
      this.folders.set(folder, entry);
    }
    return entry;
  }

  private hold(folder: string): void {
    const entry = this.entry(folder);
    entry.users++;
    if (entry.sweep) clearTimeout(entry.sweep);
    entry.sweep = null;
  }

  private release(run: Run): void {
    const entry = this.folders.get(run.folder);
    if (!entry || --entry.users > 0) return;
    entry.sweep = setTimeout(() => {
      this.folders.delete(run.folder);
      void rm(entry.store, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }, REUSE_MS);
    entry.sweep.unref();
  }

  private isSlow(folder: string): boolean {
    const at = this.slow.get(folder);
    return at !== undefined && this.now() - at < RETRY_MS;
  }

  private take(folder: string): Promise<Photo | null> {
    const entry = this.entry(folder);
    if (entry.waiting) return entry.waiting;
    const photo = entry.tail.then(async () => {
      entry.waiting = null;
      if (this.abort.signal.aborted || this.isSlow(folder)) return null;
      try {
        return await this.photograph(folder, entry.store);
      } catch (error) {
        if (error instanceof TooSlow) {
          if (!this.slow.has(folder)) this.deps.log("o git demorou demais numa pasta: as linhas mudadas dela ficam sem conta por uma hora");
          this.slow.set(folder, this.now());
        }
        return null;
      }
    });
    entry.waiting = photo;
    entry.tail = photo;
    entry.last = { photo, at: this.now() };
    return photo;
  }

  private async photograph(folder: string, store: string): Promise<Photo | null> {
    const where = await this.run(folder, ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-path", "index", "--git-path", "objects", "--git-path", "logs/HEAD"], cleanEnv(QUIET));
    const [top, index, objects, headLog] = where.split(/\r?\n/);
    if (!top || !index || !objects || !headLog) return null;
    // Antes dos arquivos: um commit no meio da foto conta como novo, e não some.
    const headLogSize = await stat(headLog).then((file) => file.size, () => null);
    const head = headLogSize === null ? await this.run(top, ["rev-parse", "--verify", "--quiet", "HEAD"], cleanEnv(QUIET)).catch(allowEmpty) : null;

    const own = join(store, "objects");
    const copy = join(store, `index-${randomUUID()}`);
    await mkdir(own, { recursive: true });
    try {
      // Com a hora do original: é por ela que o git desconfia de uma mudança feita logo depois do commit.
      await copyFile(index, copy).then(async () => {
        const at = Math.floor((await stat(index)).mtimeMs) / 1000;
        await utimes(copy, at, at);
      }, onlyMissing);
      const env = cleanEnv({ ...QUIET, ...(await this.nothingRuns(top)) }, { GIT_INDEX_FILE: copy, GIT_OBJECT_DIRECTORY: own, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects });
      const names = [...new Set(parts(await this.run(top, ["ls-files", "-z", "-m", "-d", "-o", "--exclude-standard"], env)))];
      const { ready, skipped } = await sort(top, names);
      if (ready === null) return null;
      if (ready.length > 0) await this.run(top, ["update-index", "--add", "--remove", "-z", "--stdin"], env, `${ready.join("\0")}\0`);
      const tree = (await this.run(top, ["write-tree", "--missing-ok"], env)).trim();
      return { top, tree, objects, headLog, headLogSize: headLogSize ?? 0, head, skipped };
    } finally {
      await rm(copy, { force: true }).catch(() => {});
    }
  }

  /** Os filtros (LFS e outros) e os ganchos escritos na configuração rodariam programas e gravariam no repositório. */
  private async nothingRuns(top: string): Promise<Record<string, string>> {
    const found = await this.run(top, ["config", "-z", "--name-only", "--get-regexp", "^(filter\\..*\\.(clean|process|required)|hook\\..*\\.(event|command))$"], cleanEnv(QUIET)).catch(allowEmpty);
    return Object.fromEntries(
      parts(found).map((key) => {
        if (key.startsWith("hook.")) return [`${key.slice(0, key.lastIndexOf("."))}.enabled`, "false"];
        return [key, key.endsWith(".required") ? "false" : ""];
      }),
    );
  }

  /** Destes arquivos, os que passam por um filtro: sem ele, uma foto teria a versão filtrada, e a outra, o arquivo cru. */
  private async filtered(top: string, names: readonly string[]): Promise<Set<string>> {
    if (names.length === 0) return new Set();
    const out = parts(await this.run(top, ["check-attr", "-z", "--stdin", "filter"], cleanEnv(QUIET), `${names.join("\0")}\0`));
    // Em trios: o arquivo, o atributo e o valor.
    return new Set(out.filter((_, i) => i % 3 === 0 && !["unspecified", "unset", "set"].includes(out[i + 2] ?? "")));
  }

  /** O HEAD só andou com os commits do próprio período? */
  private async sameLine(from: Photo, to: Photo): Promise<boolean> {
    const log = await readFile(to.headLog).catch(() => null);
    if (log === null) return from.head !== null && from.head === to.head;
    if (log.length < from.headLogSize) return false; // o git jogou fora entradas velhas: não há como saber
    return log
      .subarray(from.headLogSize)
      .toString("utf8")
      .split("\n")
      .filter((line) => line !== "")
      .every((line) => {
        const [before, after] = line.split(" ", 2);
        return before === after || OWN_COMMIT.test(line.slice(line.indexOf("\t") + 1));
      });
  }

  private async compare(folder: string, from: Photo, to: Photo): Promise<LineChange | null> {
    if (from.tree === to.tree) return { added: 0, removed: 0 };
    const store = this.folders.get(folder)?.store;
    if (store === undefined) return null;
    const env = cleanEnv(QUIET, { GIT_OBJECT_DIRECTORY: join(store, "objects"), GIT_ALTERNATE_OBJECT_DIRECTORIES: to.objects });
    const args = ["diff-tree", "-r", "-z", "--numstat", "--no-renames", "--no-ext-diff", "--no-textconv", "--ignore-submodules=all", from.tree, to.tree];
    const out = await this.run(to.top, args, env).catch(() => null);
    if (out === null) return null;
    const files = parts(out)
      .map((line) => {
        const [added, removed, ...name] = line.split("\t");
        return { added, removed, path: name.join("\t") };
      })
      .filter(({ added, path }) => added !== "-" && !from.skipped.has(path) && !to.skipped.has(path)); // "-": binário
    const filtered = await this.filtered(to.top, files.map(({ path }) => path)).catch(() => null);
    if (filtered === null) return null;
    const change = { added: 0, removed: 0 };
    for (const { added, removed, path } of files) {
      if (filtered.has(path)) continue;
      change.added += Number(added);
      change.removed += Number(removed);
    }
    return change;
  }

  private run(cwd: string, args: string[], env: NodeJS.ProcessEnv, input?: string): Promise<string> {
    const file = this.deps.git();
    if (file === null) return Promise.reject(new Error("sem git"));
    return new Promise((resolve, reject) => {
      const child = execFile(file, args, { cwd, env, timeout: this.deps.timeoutMs ?? TIMEOUT_MS, windowsHide: true, maxBuffer: MAX_OUTPUT, signal: this.abort.signal }, (error, out) => {
        if (!error) return resolve(out);
        // Só o prazo mata o processo sem um código de erro nosso.
        reject(error.killed && error.code === null ? new TooSlow() : error);
      });
      child.stdin?.on("error", () => {}); // o git saiu antes de ler tudo: o erro dele já conta
      child.stdin?.end(input ?? "");
    });
  }
}

/** Saiu com 1 e sem resposta: não há o que mostrar (nenhum commit ainda, nenhum filtro). */
function allowEmpty(error: unknown): string {
  if ((error as { code?: unknown }).code === 1) return "";
  throw error;
}

/** Um repositório recém-criado ainda não tem índice. */
function onlyMissing(error: NodeJS.ErrnoException): void {
  if (error.code !== "ENOENT") throw error;
}

/** Os que entram na foto e os que ficam de fora: grandes demais, trancados por outro programa, ou outro repositório. */
async function sort(top: string, names: readonly string[]): Promise<{ ready: string[] | null; skipped: Set<string> }> {
  const ready: string[] = [];
  /** Saem do índice antes de os outros entrarem: um arquivo que virou pasta, ou o contrário, não pode estar nos dois jeitos. */
  const gone: string[] = [];
  const skipped = new Set<string>();
  if (names.length > MAX_FILES) return { ready: null, skipped };
  let total = 0;
  for (const name of names) {
    const path = join(top, name);
    const info = await lstat(path).catch(() => null);
    if (info === null) gone.push(name);
    else if (info.isDirectory() && !name.endsWith("/") && !(await exists(join(path, ".git")))) gone.push(name); // virou pasta
    else if (info.isSymbolicLink()) ready.push(name);
    else if (!info.isFile() || info.size > MAX_FILE_BYTES || !(await readable(path))) skipped.add(name);
    else {
      total += info.size;
      if (total > MAX_TOTAL_BYTES) return { ready: null, skipped };
      ready.push(name);
    }
  }
  return { ready: [...gone, ...ready], skipped };
}

function exists(path: string): Promise<boolean> {
  return lstat(path).then(() => true, () => false);
}

async function readable(path: string): Promise<boolean> {
  try {
    await (await open(path, "r")).close();
    return true;
  } catch {
    return false;
  }
}
