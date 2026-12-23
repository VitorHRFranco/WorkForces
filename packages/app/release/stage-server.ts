// Monta o WorkForces Server dedicado (#45): a pasta `WorkForces-Server/` com o Node do sistema (conferido por SHA-256),
// o servidor em arquivo único, o better-sqlite3 só com o binário do sistema, o mapa, os textos e o script de início, e
// compacta em zip (Windows) ou tar.gz (Linux). Roda com `node release/stage-server.ts [--target <alvo>]...` depois de
// `pnpm build`; sem --target, monta todos (no Windows, só o do Windows). Fica ao lado do stage.ts do app para usar o mesmo esbuild e os mesmos auxiliares.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle, copyPackage, markAsModule, packageDir, sha256 } from "./stage.ts";

export type ServerTarget = "win32-x64" | "linux-x64" | "linux-arm64";
export const SERVER_TARGETS: readonly ServerTarget[] = ["win32-x64", "linux-x64", "linux-arm64"];

/** O `release/node.json`: a versão do Node e o hash oficial de cada arquivo. */
interface NodePin {
  version: string;
  sha256: string;
  linuxX64Sha256: string;
  linuxArm64Sha256: string;
}

/** O nome do pacote de cada sistema, sem a versão: o site aponta para releases/latest/download/<nome> (#53). */
export function archiveName(target: ServerTarget): string {
  return target === "win32-x64" ? "WorkForces-Server-windows-x64.zip" : `WorkForces-Server-${target}.tar.gz`;
}

/** De onde vem o Node de cada sistema e o hash do `node.json` que ele precisa ter. */
export function nodeDownload(node: NodePin, target: ServerTarget): { url: string; sha256: string } {
  if (target === "win32-x64") return { url: `https://nodejs.org/dist/v${node.version}/win-x64/node.exe`, sha256: node.sha256 };
  return { url: `https://nodejs.org/dist/v${node.version}/node-v${node.version}-${target}.tar.xz`, sha256: target === "linux-x64" ? node.linuxX64Sha256 : node.linuxArm64Sha256 };
}

/** O script de início, na pasta do servidor: roda o Node que vem junto com o `dedicated.js`. */
export function startScript(target: ServerTarget): { file: string; text: string } {
  return target === "win32-x64"
    ? // Com dois cliques, a janela fecharia no erro (server.json inválido, porta em uso) antes de dar para ler: pausa.
      { file: "start.cmd", text: '@echo off\r\ncd /d "%~dp0"\r\nnode\\node.exe server\\dedicated.js\r\nif errorlevel 1 pause\r\n' }
    : { file: "start.sh", text: '#!/bin/sh\ncd "$(dirname "$0")"\nexec ./node/node server/dedicated.js\n' };
}

/** Baixa para `dest` e só aceita se o SHA-256 conferir. */
async function downloadVerified(url: string, dest: string, expected: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`não consegui baixar ${url} (${response.status})`);
  writeFileSync(dest, Buffer.from(await response.arrayBuffer()));
  const got = await sha256(dest);
  if (got !== expected) {
    rmSync(dest, { force: true });
    throw new Error(`${url} não confere com release/node.json (esperava ${expected}, veio ${got})`);
  }
}

/** Grava o binário do Node em `<root>/node/`: o node.exe no Windows; no Linux, o `bin/node` tirado do tar.xz oficial. */
async function stageNodeFor(target: ServerTarget, node: NodePin, root: string, work: string): Promise<void> {
  const { url, sha256: expected } = nodeDownload(node, target);
  mkdirSync(join(root, "node"), { recursive: true });
  if (target === "win32-x64") {
    await downloadVerified(url, join(root, "node", "node.exe"), expected);
    return;
  }
  const tarball = join(work, `node-${node.version}-${target}.tar.xz`);
  await downloadVerified(url, tarball, expected);
  execFileSync("tar", ["-xJf", tarball, "-C", join(root, "node"), "--strip-components=2", `node-v${node.version}-${target}/bin/node`], { stdio: "inherit" });
  chmodSync(join(root, "node", "node"), 0o755);
}

/** Compacta `<parent>/WorkForces-Server` em `out`: zip pelo `tar -a` (Windows) ou `zip` (Linux), tar.gz pelo `tar`. */
function compress(target: ServerTarget, parent: string, out: string): void {
  if (target !== "win32-x64") {
    execFileSync("tar", ["-czf", out, "-C", parent, "WorkForces-Server"], { stdio: "inherit" });
  } else if (process.platform === "win32") {
    // O tar.exe do Windows (bsdtar) faz zip com -a; o do Git Bash, se vier antes no PATH, leria "C:" como um host.
    const windowsTar = join(process.env.SystemRoot ?? "C:/Windows", "System32", "tar.exe");
    execFileSync(windowsTar, ["-a", "-cf", out, "-C", parent, "WorkForces-Server"], { stdio: "inherit" });
  } else {
    execFileSync("zip", ["-qr", out, "WorkForces-Server"], { cwd: parent, stdio: "inherit" });
  }
}

async function main(): Promise<void> {
  const targets = process.argv.flatMap((arg, i) => (process.argv[i - 1] === "--target" ? [arg] : []));
  // No Windows o pacote de Linux sai errado: o tar e o NTFS não guardam o "executável" do start.sh e do node. Sem --target,
  // monta só o do Windows; pedido explícito de um de Linux, recusa.
  const buildable = process.platform === "win32" ? SERVER_TARGETS.filter((target) => target === "win32-x64") : [...SERVER_TARGETS];
  const chosen = (targets.length > 0 ? targets : buildable) as ServerTarget[];
  for (const target of chosen) if (!SERVER_TARGETS.includes(target)) throw new Error(`--target pede ${SERVER_TARGETS.join(" ou ")}`);
  if (process.platform === "win32" && chosen.some((target) => target !== "win32-x64")) throw new Error("os pacotes de Linux se montam no Linux (no Windows eles perdem o executável do start.sh e do node)");

  const appDir = fileURLToPath(new URL("..", import.meta.url));
  const repo = join(appDir, "..", "..");
  const node = JSON.parse(readFileSync(join(appDir, "release", "node.json"), "utf8")) as NodePin;
  const stageRoot = join(appDir, "release", "stage-server");
  const outDir = join(appDir, "release", "out-server");
  mkdirSync(outDir, { recursive: true });
  const serverManifest = join(repo, "packages", "server", "package.json");

  for (const target of chosen) {
    const parent = join(stageRoot, target);
    const root = join(parent, "WorkForces-Server");
    rmSync(parent, { recursive: true, force: true });
    mkdirSync(join(root, "server"), { recursive: true });

    // O servidor em arquivo único; o better-sqlite3 fica fora, só com o lib/ e o binário deste sistema.
    await bundle(join(repo, "packages", "server", "dist", "dedicated.js"), join(root, "server", "dedicated.js"), ["better-sqlite3", "bufferutil", "utf-8-validate"]);
    markAsModule(join(root, "server"));
    const keep = (rel: string): boolean => rel.startsWith("lib/") || ["package.json", "LICENSE", `prebuilds/${target}.node`].includes(rel);
    copyPackage(packageDir(serverManifest, "better-sqlite3"), join(root, "server", "node_modules"), "better-sqlite3", keep);
    cpSync(join(repo, "assets", "map"), join(root, "server", "map"), { recursive: true });

    cpSync(join(appDir, "release", "server-README.txt"), join(root, "README.txt"));
    cpSync(join(repo, "LICENSE"), join(root, "LICENSE"));
    cpSync(join(repo, "assets", "CREDITS.md"), join(root, "CREDITS.md"));
    const script = startScript(target);
    writeFileSync(join(root, script.file), script.text);
    if (target !== "win32-x64") chmodSync(join(root, script.file), 0o755);

    await stageNodeFor(target, node, root, parent);
    const out = join(outDir, archiveName(target));
    rmSync(out, { force: true });
    compress(target, parent, out);
    console.log(`montado: ${out}`);
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
