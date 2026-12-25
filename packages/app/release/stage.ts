// Monta o que o electron-builder empacota: o app, o servidor e a ponte em arquivos únicos, os módulos nativos já
// compilados e o node.exe oficial conferido por SHA-256. Roda com `node release/stage.ts` (Node 24 apaga os tipos):
// só sintaxe apagável e nenhum import de outro .ts. Depois de `pnpm build`.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RUNTIME_BANNER = 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);';
const MISMATCH = "o node.exe baixado não confere com release/node.json";

export function stagedPackageJson(app: { version: string }, koffiVersion: string): object {
  return {
    name: "workforces",
    productName: "WorkForces",
    // O electron-builder leva os dois para "Aplicativos instalados" (editor e descrição).
    description: "Escritório virtual 2D para times que trabalham com agentes de código.",
    author: { name: "Vitor Hugo Ribeiro Franco" },
    version: app.version,
    type: "module",
    main: "main.js",
    dependencies: { koffi: koffiVersion },
  };
}

export function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

export function nodeUrl(version: string): string {
  return `https://nodejs.org/dist/v${version}/win-x64/node.exe`;
}

/** O Node oficial de Linux x64 (#16): o tar.xz, de onde sai só o `bin/node`. */
export function linuxNodeUrl(version: string): string {
  return `https://nodejs.org/dist/v${version}/node-v${version}-linux-x64.tar.xz`;
}

/** Um arquivo ESM só: o `require` que os pacotes CJS embutidos esperam vem do banner. */
export async function bundle(entry: string, outfile: string, external: string[]): Promise<void> {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    banner: { js: RUNTIME_BANNER },
    external,
    logLevel: "warning",
  });
}

/** O `.js` do arquivo único é ESM; sem isso o Node precisaria adivinhar pelo conteúdo. */
export function markAsModule(dir: string): void {
  writeFileSync(join(dir, "package.json"), `${JSON.stringify({ type: "module" })}\n`);
}

/** Copia um pacote instalado (seguindo os links do pnpm) para `<toNodeModules>/<name>`, só os arquivos que `keep` aceitar. */
export function copyPackage(fromDir: string, toNodeModules: string, name: string, keep?: (relPath: string) => boolean): void {
  const root = realpathSync(fromDir);
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(root, rel))) {
      const path = rel ? `${rel}/${entry}` : entry;
      // `statSync` segue o link: no pnpm, o que parece pasta ou arquivo do pacote pode ser um atalho.
      if (statSync(join(root, path)).isDirectory()) walk(path);
      else if (!keep || keep(path)) {
        mkdirSync(dirname(join(toNodeModules, name, path)), { recursive: true });
        copyFileSync(join(root, path), join(toNodeModules, name, path));
      }
    }
  };
  walk("");
}

/** A pasta do pacote `name`, como o pacote em `fromPackageJson` o enxerga (no pnpm, é o link do node_modules dele). */
export function packageDir(fromPackageJson: string, name: string): string {
  const entry = createRequire(realpathSync(fromPackageJson)).resolve(name);
  let dir = dirname(entry);
  for (;;) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest) && (JSON.parse(readFileSync(manifest, "utf8")) as { name?: string }).name === name) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`não achei a pasta de ${name}`);
    dir = parent;
  }
}

/** Grava o node.exe em `runtimeDir/node`, mas só depois de conferir o SHA-256. */
export async function stageNode(node: { version: string; sha256: string }, runtimeDir: string, localExe?: string): Promise<void> {
  const temp = join(runtimeDir, "node.exe.baixando");
  mkdirSync(runtimeDir, { recursive: true });
  if (localExe) cpSync(localExe, temp);
  else {
    const response = await fetch(nodeUrl(node.version));
    if (!response.ok) throw new Error(`não consegui baixar o node.exe (${response.status})`);
    writeFileSync(temp, Buffer.from(await response.arrayBuffer()));
  }
  try {
    if ((await sha256(temp)) !== node.sha256) throw new Error(MISMATCH);
    mkdirSync(join(runtimeDir, "node"), { recursive: true });
    cpSync(temp, join(runtimeDir, "node", "node.exe"));
  } finally {
    rmSync(temp, { force: true });
  }
}

/** No Linux (#16): baixa o tar.xz oficial, confere o SHA-256 e grava o `bin/node` (executável) em `runtimeDir/node/node`. */
export async function stageLinuxNode(node: { version: string; linuxX64Sha256: string }, runtimeDir: string): Promise<void> {
  const tarball = join(runtimeDir, "node.tar.xz.baixando");
  mkdirSync(join(runtimeDir, "node"), { recursive: true });
  try {
    const response = await fetch(linuxNodeUrl(node.version));
    if (!response.ok) throw new Error(`não consegui baixar o Node de Linux (${response.status})`);
    writeFileSync(tarball, Buffer.from(await response.arrayBuffer()));
    if ((await sha256(tarball)) !== node.linuxX64Sha256) throw new Error("o Node de Linux baixado não confere com release/node.json");
    execFileSync("tar", ["-xJf", tarball, "-C", join(runtimeDir, "node"), "--strip-components=2", `node-v${node.version}-linux-x64/bin/node`], { stdio: "inherit" });
    chmodSync(join(runtimeDir, "node", "node"), 0o755);
  } finally {
    rmSync(tarball, { force: true });
  }
}

/**
 * O carimbo da montagem: 12 hex do SHA-256 de todos os arquivos de `server/` e `bridge/` (caminho relativo com `/` e
 * conteúdo, em ordem fixa). Qualquer mudança no servidor, na ponte ou nos módulos nativos muda o carimbo, e o app instalado
 * por cima da mesma versão copia o runtime de novo em vez de reaproveitar o antigo.
 */
export function runtimeBuild(runtimeDir: string): string {
  const files: string[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(runtimeDir, rel), { withFileTypes: true })) {
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk("server");
  walk("bridge");
  const hash = createHash("sha256");
  for (const path of files.sort()) {
    const content = readFileSync(join(runtimeDir, path));
    // O tamanho separa um arquivo do outro: nenhum par de caminho e conteúdo se confunde com outro.
    hash.update(`${path}\0${content.length}\0`);
    hash.update(content);
  }
  return hash.digest("hex").slice(0, 12);
}

/** Grava o runtime.json que o app lê (a versão do Node e o carimbo da montagem) e devolve o carimbo. Vem por último, com o servidor e a ponte prontos. */
export function writeRuntimeInfo(runtimeDir: string, nodeVersion: string): string {
  const build = runtimeBuild(runtimeDir);
  writeFileSync(join(runtimeDir, "runtime.json"), `${JSON.stringify({ node: nodeVersion, build })}\n`);
  return build;
}

const startsWithAny = (rel: string, prefixes: string[]): boolean => prefixes.some((prefix) => rel.startsWith(prefix));

async function main(): Promise<void> {
  const flag = process.argv.indexOf("--target");
  const target = flag >= 0 ? (process.argv[flag + 1] ?? "") : "win32-x64";
  if (!/^[a-z0-9]+-[a-z0-9]+$/.test(target)) throw new Error("--target pede <plataforma>-<arquitetura>");

  const appDir = fileURLToPath(new URL("..", import.meta.url));
  const repo = join(appDir, "..", "..");
  const stage = join(appDir, "release", "stage");
  const appOut = join(stage, "app");
  const runtimeOut = join(stage, "runtime");
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(appOut, { recursive: true });

  const appManifest = join(appDir, "package.json");
  const app = JSON.parse(readFileSync(appManifest, "utf8")) as { version: string };
  const node = JSON.parse(readFileSync(join(appDir, "release", "node.json"), "utf8")) as { version: string; sha256: string; linuxX64Sha256: string };
  if (target !== "win32-x64" && target !== "linux-x64") throw new Error("--target pede win32-x64 ou linux-x64");
  // Os módulos nativos de outra plataforma não estão instalados aqui: cada alvo se monta no próprio sistema.
  if (target !== `${process.platform}-${process.arch}`) throw new Error(`o alvo ${target} se monta num ${target} (aqui é ${process.platform}-${process.arch})`);

  // App: o main.js em arquivo único, as telas e o koffi (módulo nativo, fica fora do arquivo).
  const optional = ["bufferutil", "utf-8-validate"];
  await bundle(join(appDir, "dist", "main.js"), join(appOut, "main.js"), ["electron", "koffi", ...optional]);
  for (const preload of ["preload.cjs", "sharing-preload.cjs"]) cpSync(join(appDir, "dist", preload), join(appOut, preload));
  cpSync(join(repo, "packages", "client", "dist"), join(appOut, "client"), { recursive: true });
  const koffi = packageDir(appManifest, "koffi");
  const koffiVersion = (JSON.parse(readFileSync(join(koffi, "package.json"), "utf8")) as { version: string }).version;
  writeFileSync(join(appOut, "package.json"), `${JSON.stringify(stagedPackageJson(app, koffiVersion), null, 2)}\n`);
  // A página da licença do instalador assistido lê daqui (o NSIS quer .txt, .rtf ou .html).
  cpSync(join(repo, "LICENSE"), join(stage, "LICENSE.txt"));
  const modules = join(appOut, "node_modules");
  // Do koffi só o que roda: sem a documentação, o código-fonte em C++ e as dependências de compilação.
  const koffiRuntime = (rel: string): boolean => !startsWithAny(rel, ["doc/", "vendor/", "lib/"]) && !/\.(cc|hh|inc)$|CMakeLists\.txt$/.test(rel);
  copyPackage(koffi, modules, "koffi", koffiRuntime);
  copyPackage(packageDir(join(koffi, "package.json"), `@koromix/koffi-${target}`), modules, `@koromix/koffi-${target}`);

  // Servidor: o better-sqlite3 só precisa do lib/ e do binário da plataforma (o node-addon-api é só de compilação).
  const serverOut = join(runtimeOut, "server");
  const serverManifest = join(repo, "packages", "server", "package.json");
  await bundle(join(repo, "packages", "server", "dist", "embedded.js"), join(serverOut, "embedded.js"), ["better-sqlite3", ...optional]);
  markAsModule(serverOut);
  const sqliteKeep = (rel: string): boolean => startsWithAny(rel, ["lib/"]) || ["package.json", "LICENSE", `prebuilds/${target}.node`].includes(rel);
  copyPackage(packageDir(serverManifest, "better-sqlite3"), join(serverOut, "node_modules"), "better-sqlite3", sqliteKeep);
  cpSync(join(repo, "assets", "map"), join(serverOut, "map"), { recursive: true });

  // Ponte: o node-pty carrega o pacote da plataforma pelo nome, então os dois ficam lado a lado.
  const bridgeOut = join(runtimeOut, "bridge");
  const bridgeManifest = join(repo, "packages", "bridge", "package.json");
  await bundle(join(repo, "packages", "bridge", "dist", "cli.js"), join(bridgeOut, "cli.js"), ["@lydell/node-pty"]);
  markAsModule(bridgeOut);
  const pty = packageDir(bridgeManifest, "@lydell/node-pty");
  copyPackage(pty, join(bridgeOut, "node_modules"), "@lydell/node-pty");
  copyPackage(packageDir(join(pty, "package.json"), `@lydell/node-pty-${target}`), join(bridgeOut, "node_modules"), `@lydell/node-pty-${target}`);

  // Node: no Windows, o de WF_NODE_EXE (se existir) no lugar do download, conferido do mesmo jeito; no Linux, o do tar.xz.
  if (target === "linux-x64") await stageLinuxNode(node, runtimeOut);
  else {
    const local = process.env.WF_NODE_EXE;
    await stageNode(node, runtimeOut, local && existsSync(local) ? local : undefined);
  }
  const build = writeRuntimeInfo(runtimeOut, node.version);
  console.log(`montado em ${stage} (${target}, Node ${node.version}, montagem ${build})`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
