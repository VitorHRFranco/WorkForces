import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bundledWorks, collectLibraries } from "../vite/credits-plugin";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wf-libs-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Um pacote do monorepo com as suas dependências, e cada dependência instalada em node_modules com o package.json dado. */
function workspace(name: string, deps: Record<string, string>, installed: Record<string, { pkg: object; license?: [string, string] }>): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name, dependencies: deps }));
  for (const [dep, { pkg, license }] of Object.entries(installed)) {
    const depDir = join(dir, "node_modules", dep);
    mkdirSync(depDir, { recursive: true });
    writeFileSync(join(depDir, "package.json"), JSON.stringify({ name: dep, ...pkg }));
    if (license) writeFileSync(join(depDir, license[0]), license[1]);
  }
  return dir;
}

describe("as bibliotecas dos créditos, coletadas no build", () => {
  it("nome, versão, licença e o texto dela; sem as do próprio monorepo", () => {
    const a = workspace(
      "a",
      { mit: "1.0.0", isc: "2.0.0", nada: "3.0.0", "@workforces/protocol": "workspace:*" },
      {
        mit: { pkg: { version: "1.0.0", license: "MIT" }, license: ["LICENSE", "texto MIT"] },
        isc: { pkg: { version: "2.0.0", licenses: [{ type: "ISC" }] } },
        nada: { pkg: { version: "3.0.0" } },
      },
    );
    expect(collectLibraries([a])).toEqual([
      { name: "isc", version: "2.0.0", license: "ISC", text: null },
      { name: "mit", version: "1.0.0", license: "MIT", text: "texto MIT" },
      { name: "nada", version: "3.0.0", license: "sem licença declarada", text: null },
    ]);
  });

  it("a mesma biblioteca em dois pacotes aparece uma vez, com a versão mais alta", () => {
    const a = workspace("a", { zod: "1.2.0" }, { zod: { pkg: { version: "1.2.0", license: "MIT" } } });
    const b = workspace("b", { zod: "1.10.0" }, { zod: { pkg: { version: "1.10.0", license: "MIT" }, license: ["license.md", "texto"] } });
    expect(collectLibraries([a, b])).toEqual([{ name: "zod", version: "1.10.0", license: "MIT", text: "texto" }]);
  });

  it("as dependências das dependências também entram (vão juntas no app), sem repetir e sem laço em ciclo", () => {
    const a = workspace(
      "a",
      { fastify: "5.0.0" },
      {
        fastify: { pkg: { version: "5.0.0", license: "MIT", dependencies: { pino: "^9" }, optionalDependencies: { "pty-win": "1" } } },
        pino: { pkg: { version: "9.1.0", license: "MIT", dependencies: { fastify: "^5" } } },
        "pty-win": { pkg: { version: "1.0.0", license: "MIT" } },
      },
    );
    expect(collectLibraries([a]).map((library) => library.name)).toEqual(["fastify", "pino", "pty-win"]);
  });

  it("um extra (o Electron, que é devDependency mas vai no app) entra pelo nome", () => {
    const a = workspace("a", {}, { electron: { pkg: { version: "44.7.2", license: "MIT" }, license: ["LICENSE", "electron"] } });
    expect(collectLibraries([a], [{ from: a, name: "electron" }])).toEqual([{ name: "electron", version: "44.7.2", license: "MIT", text: "electron" }]);
  });

  it("sem arquivo de licença, usa o de um irmão do mesmo escopo e da mesma licença, avisando de onde veio", () => {
    const a = workspace(
      "a",
      { "@xterm/xterm": "6.0.0", "@xterm/headless": "6.0.0" },
      {
        "@xterm/xterm": { pkg: { version: "6.0.0", license: "MIT" }, license: ["LICENSE", "texto do xterm"] },
        "@xterm/headless": { pkg: { version: "6.0.0", license: "MIT" } },
      },
    );
    const headless = collectLibraries([a]).find((library) => library.name === "@xterm/headless")!;
    expect(headless.text).toBe("(texto da licença de @xterm/xterm)\n\ntexto do xterm");
  });

  it("o texto emprestado não passa adiante: todos os sem arquivo citam o irmão que tinha o arquivo (#37)", () => {
    const a = workspace(
      "a",
      { "@x/a": "1.0.0", "@x/b": "1.0.0", "@x/c": "1.0.0" },
      {
        "@x/a": { pkg: { version: "1.0.0", license: "MIT" } },
        "@x/b": { pkg: { version: "1.0.0", license: "MIT" } },
        "@x/c": { pkg: { version: "1.0.0", license: "MIT" }, license: ["LICENSE", "texto do c"] },
      },
    );
    const texts = collectLibraries([a]).map((library) => library.text);
    expect(texts).toEqual(["(texto da licença de @x/c)\n\ntexto do c", "(texto da licença de @x/c)\n\ntexto do c", "texto do c"]);
  });

  it("o arquivo de licença aceita COPYING e LICENCE.txt", () => {
    const a = workspace("a", { x: "1.0.0" }, { x: { pkg: { version: "1.0.0", license: "GPL" }, license: ["COPYING", "gpl"] } });
    expect(collectLibraries([a])[0]!.text).toBe("gpl");
  });
});

// O que vai no app sem ser um pacote instalado: a licença de cada um exige o texto dela junto.
it("o RNNoise, a compilação dele e os Lobe Icons entram na lista com o texto da licença", () => {
  const works = bundledWorks(join(import.meta.dirname, "../../.."));
  expect(works.map(({ name, license }) => [name, license])).toEqual([
    ["Lobe Icons", "MIT"],
    ["RNNoise", "BSD-3-Clause"],
    ["rnnoise-wasm", "Apache-2.0"],
  ]);
  const text = (name: string) => works.find((work) => work.name === name)!.text;
  expect(text("Lobe Icons")).toContain("Copyright (c) 2023 LobeHub");
  expect(text("RNNoise")).toContain("Redistributions in binary form must reproduce the above copyright");
  expect(text("rnnoise-wasm")).toContain("Version 2.0, January 2004");
});
