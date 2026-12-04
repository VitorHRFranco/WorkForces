import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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

/**
 * As `dependencies` dos pacotes que vão no app (as `workspace:*` ficam de fora), lidas do `node_modules` de cada pacote (o pnpm
 * deixa um link ali): nome, versão, licença e o texto dela. A mesma biblioteca em dois pacotes aparece uma vez, com a versão mais alta.
 */
export function collectLibraries(packageDirs: string[]): Library[] {
  const found = new Map<string, Library>();
  for (const dir of packageDirs) {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
    for (const [name, range] of Object.entries(pkg.dependencies ?? {})) {
      if (range.startsWith("workspace:")) continue;
      const depDir = join(dir, "node_modules", name);
      const manifest = join(depDir, "package.json");
      if (!existsSync(manifest)) {
        console.warn(`créditos: não achei ${name} em ${dir}`);
        continue;
      }
      const dep = JSON.parse(readFileSync(manifest, "utf8")) as { version?: string; license?: unknown; licenses?: unknown };
      const library: Library = { name, version: dep.version ?? "?", license: licenseOf(dep), text: licenseText(depDir) };
      const previous = found.get(name);
      if (!previous || newer(library.version, previous.version)) found.set(name, library);
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** O módulo virtual `virtual:bibliotecas`: a lista de bibliotecas dos Créditos, montada no build. */
export function creditsPlugin(repoRoot: string): Plugin {
  const dirs = ["client", "app", "bridge", "server", "protocol"].map((name) => join(repoRoot, "packages", name));
  return {
    name: "workforces-creditos",
    resolveId: (id) => (id === VIRTUAL_ID ? RESOLVED_ID : null),
    load: (id) => (id === RESOLVED_ID ? `export default ${JSON.stringify(collectLibraries(dirs))};` : null),
  };
}
