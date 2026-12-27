import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Plugin } from "vite";

/** Uma biblioteca de código aberto que vai no app, para os Créditos. */
export interface Library {
  name: string;
  version: string;
  license: string;
  text: string | null;
}

const LICENSE_FILE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;
const VIRTUAL_ID = "virtual:bibliotecas";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;

/** Compara versões por partes numéricas (1.10.0 > 1.2.0), sem dependência nova. */
function newer(a: string, b: string): boolean {
  const pa = a.split(/[.+-]/).map((part) => Number.parseInt(part, 10) || 0);
  const pb = b.split(/[.+-]/).map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

function licenseOf(pkg: { license?: unknown; licenses?: unknown }): string {
  if (typeof pkg.license === "string" && pkg.license !== "") return pkg.license;
  if (pkg.license && typeof pkg.license === "object" && typeof (pkg.license as { type?: unknown }).type === "string") return (pkg.license as { type: string }).type;
  // O campo antigo `licenses: [{ type }]`.
  if (Array.isArray(pkg.licenses)) {
    const types = pkg.licenses.map((entry) => (entry && typeof entry === "object" ? (entry as { type?: unknown }).type : entry)).filter((type): type is string => typeof type === "string");
    if (types.length > 0) return types.join(" OR ");
  }
  return "sem licença declarada";
}

function licenseText(dir: string): string | null {
  const file = readdirSync(dir).find((name) => LICENSE_FILE.test(name));
  return file === undefined ? null : readFileSync(join(dir, file), "utf8");
}

interface Manifest {
  version?: string;
  license?: unknown;
  licenses?: unknown;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

/**
 * A pasta de `name` como o Node a acharia a partir de `fromDir`: subindo pelas pastas (a partir do caminho real, que no pnpm é
 * `.pnpm/<pacote>@<versão>/node_modules/<pacote>`, onde as dependências dele ficam lado a lado) e olhando cada `node_modules`.
 */
function resolvePackage(name: string, fromDir: string): string | null {
  let dir = realpathSync(fromDir);
  for (;;) {
    const candidates = [join(dir, "node_modules", name)];
    if (basename(dir) === "node_modules") candidates.push(join(dir, name));
    for (const candidate of candidates) if (existsSync(join(candidate, "package.json"))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * As bibliotecas que vão no app: as `dependencies` dos pacotes do monorepo (as `workspace:*` ficam de fora) e, uma a uma, as
 * dependências delas (também vão juntas, empacotadas), mais os `extras` (o Electron, que é devDependency mas é o runtime).
 * Nome, versão, licença e o texto dela; a mesma biblioteca aparece uma vez, com a versão mais alta.
 */
export function collectLibraries(packageDirs: string[], extras: { from: string; name: string }[] = []): Library[] {
  const found = new Map<string, Library>();
  const visited = new Set<string>();
  const visit = (name: string, fromDir: string, optional: boolean) => {
    const depDir = resolvePackage(name, fromDir);
    if (depDir === null) {
      // Opcional de outra plataforma (o node-pty de Linux no Windows, por exemplo) não está instalado: não é erro.
      if (!optional) console.warn(`créditos: não achei ${name} a partir de ${fromDir}`);
      return;
    }
    const real = realpathSync(depDir);
    if (visited.has(real)) return;
    visited.add(real);
    const dep = JSON.parse(readFileSync(join(depDir, "package.json"), "utf8")) as Manifest;
    const library: Library = { name, version: dep.version ?? "?", license: licenseOf(dep), text: licenseText(depDir) };
    const previous = found.get(name);
    if (!previous || newer(library.version, previous.version)) found.set(name, library);
    for (const child of Object.keys(dep.dependencies ?? {})) visit(child, depDir, false);
    for (const child of Object.keys(dep.optionalDependencies ?? {})) visit(child, depDir, true);
  };
  for (const dir of packageDirs) {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
    for (const [name, range] of Object.entries(pkg.dependencies ?? {})) if (!range.startsWith("workspace:")) visit(name, dir, false);
  }
  for (const extra of extras) visit(extra.name, extra.from, false);
  // Sem arquivo de licença, o texto de um irmão do mesmo escopo e da mesma licença (o @xterm/headless usa o do @xterm/xterm).
  // Só vale irmão que tinha o arquivo de início: um que recebeu o texto de outro não passa adiante (o nome sairia errado).
  const withOwnText = [...found.values()].filter((library) => library.text !== null);
  for (const library of found.values()) {
    if (library.text !== null || !library.name.startsWith("@")) continue;
    const scope = library.name.split("/")[0]!;
    const sibling = withOwnText.find((other) => other.license === library.license && other.name.split("/")[0] === scope);
    if (sibling) library.text = `(texto da licença de ${sibling.name})\n\n${sibling.text}`;
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** O que vai no app sem ser um pacote instalado, e cuja licença exige o texto dela junto (em assets/licenses). */
const BUNDLED = [
  { name: "Lobe Icons", license: "MIT", file: "lobe-icons.txt" },
  { name: "RNNoise", license: "BSD-3-Clause", file: "rnnoise.txt" },
  { name: "rnnoise-wasm", license: "Apache-2.0", file: "rnnoise-wasm.txt" },
];

export function bundledWorks(repoRoot: string): Library[] {
  return BUNDLED.map(({ name, license, file }) => ({ name, version: "", license, text: readFileSync(join(repoRoot, "assets", "licenses", file), "utf8") }));
}

/** O módulo virtual `virtual:bibliotecas`: a lista de bibliotecas dos Créditos, montada no build. */
export function creditsPlugin(repoRoot: string): Plugin {
  const dirs = ["client", "app", "bridge", "server", "protocol"].map((name) => join(repoRoot, "packages", name));
  return {
    name: "workforces-creditos",
    resolveId: (id) => (id === VIRTUAL_ID ? RESOLVED_ID : null),
    load(id) {
      if (id !== RESOLVED_ID) return null;
      // No dev, a lista se refaz quando um package.json do monorepo muda: chamado aqui, o Vite liga os arquivos a este módulo.
      for (const dir of dirs) this.addWatchFile(join(dir, "package.json"));
      // O Electron é devDependency do app, mas é o runtime que vai no instalador.
      const libraries = [...collectLibraries(dirs, [{ from: join(repoRoot, "packages", "app"), name: "electron" }]), ...bundledWorks(repoRoot)];
      return `export default ${JSON.stringify(libraries.sort((a, b) => a.name.localeCompare(b.name)))};`;
    },
  };
}
