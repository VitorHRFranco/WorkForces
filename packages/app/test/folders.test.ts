import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALIAS_PATTERN } from "@workforces/protocol";
import { FolderStore, aliasFromFolderName } from "../src/agents/folders.js";
import { setAppLanguage } from "../src/i18n.js";

// Estes testes conferem as mensagens em português (o app segue o idioma escolhido; o padrão é o inglês).
setAppLanguage("pt-BR");

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-folders-"));
  file = join(dir, "agents.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const makeDir = (name: string): string => {
  const path = join(dir, name);
  mkdirSync(path, { recursive: true });
  return path;
};

describe("FolderStore", () => {
  const never = () => false;

  it("o apelido sai do nome da pasta, sempre dentro da regra", () => {
    const cases: [string, string][] = [
      ["Meu Projeto", "meu-projeto"],
      ["Ação_Rápida!", "acao-rapida"],
      ["###", "pasta"],
      ["📁 novo", "novo"],
      ["a".repeat(40), "a".repeat(32)],
      ["-x-", "x"],
    ];
    for (const [name, alias] of cases) {
      expect(aliasFromFolderName(name)).toBe(alias);
      expect(ALIAS_PATTERN.test(aliasFromFolderName(name))).toBe(true);
    }
  });

  it("registra a pasta escolhida: nome repetido em outro caminho vira nome-2; a mesma pasta, o mesmo apelido", () => {
    const store = FolderStore.load(file);
    const one = makeDir("um/api");
    const two = makeDir("dois/api");
    expect(store.register(one, never, 1)).toEqual({ ok: true, alias: "api" });
    expect(store.register(two, never, 2)).toEqual({ ok: true, alias: "api-2" });
    expect(store.register(one, never, 3)).toEqual({ ok: true, alias: "api" });
    expect(FolderStore.load(file).list().map((folder) => folder.alias)).toEqual(["api", "api-2"]);
    const long = "b".repeat(32);
    expect(store.register(makeDir(`x/${long}`), never, 4)).toEqual({ ok: true, alias: long });
    expect(store.register(makeDir(`y/${long}`), never, 5)).toEqual({ ok: true, alias: `${"b".repeat(30)}-2` });
  });

  it("com 50 pastas, esquece a usada há mais tempo que não tem agente aberto; todas em uso, recusa", () => {
    const store = FolderStore.load(file);
    const paths = Array.from({ length: 50 }, (_, i) => makeDir(`p${i + 1}`));
    paths.forEach((path, i) => expect(store.register(path, never, i + 1).ok).toBe(true));
    expect(store.register(makeDir("nova"), never, 100)).toMatchObject({ ok: true });
    expect(store.list().some((folder) => folder.path === paths[0])).toBe(false);
    expect(store.list()).toHaveLength(50);
    const busy = (path: string) => path === paths[1];
    expect(store.register(makeDir("outra"), busy, 101)).toMatchObject({ ok: true });
    expect(store.list().some((folder) => folder.path === paths[1])).toBe(true);
    expect(store.list().some((folder) => folder.path === paths[2])).toBe(false);
    expect(store.register(makeDir("mais"), () => true, 102)).toEqual({ ok: false, error: "Já há 50 pastas com agentes abertos. Feche um agente antes." });
    expect(store.list()).toHaveLength(50);
  });

  it("a última pasta usada é a do último registro; um arquivo antigo, sem usedAt, ainda não tem", () => {
    const old = makeDir("antiga");
    writeFileSync(file, JSON.stringify({ version: 1, folders: [{ alias: "antiga", path: old }], secretPatterns: [] }));
    const store = FolderStore.load(file);
    expect(store.list().map((folder) => folder.alias)).toEqual(["antiga"]);
    expect(store.lastUsedPath()).toBeUndefined();
    const fresh = makeDir("nova");
    store.register(fresh, never, 10);
    expect(store.lastUsedPath()).toBe(fresh);
    store.register(old, never, 20);
    expect(FolderStore.load(file).lastUsedPath()).toBe(old);
  });

  it("as regras de hoje para a pasta continuam", () => {
    const store = FolderStore.load(file);
    // A recusa vai para a página: nunca leva o caminho (spec 12, a página nunca recebe um caminho).
    const missing = store.register(join(dir, "nao-existe"), never, 1);
    expect(missing).toEqual({ ok: false, error: "Essa pasta não pode ser usada. Escolha outra." });
    expect(JSON.stringify(missing)).not.toContain(dir);
    expect(store.register(makeDir("x;y"), never, 1, "win32")).toEqual({ ok: false, error: "O caminho não pode ter “;” (o Windows Terminal não abre a pasta)." });
  });

  it("no Linux o ; no caminho vale: a recusa é só do Windows Terminal (#16)", () => {
    const store = FolderStore.load(file);
    expect(store.register(makeDir("x;y"), never, 1, "linux")).toEqual({ ok: true, alias: "x-y" });
  });

  it("arquivo corrompido vira lista vazia e cópia .bad", () => {
    writeFileSync(file, "{oops");
    const log: string[] = [];
    const store = FolderStore.load(file, (m) => log.push(m));
    expect(store.list()).toEqual([]);
    expect(store.secretPatterns()).toEqual([]);
    expect(existsSync(`${file}.bad`)).toBe(true);
    expect(log).toHaveLength(1);
  });

  it("erro de leitura que não é arquivo ausente não deixa o register sobrescrever o arquivo", () => {
    mkdirSync(file);
    const log: string[] = [];
    const store = FolderStore.load(file, (m) => log.push(m));
    expect(log).toHaveLength(1);
    expect(() => store.register(makeDir("a"), () => false, 1)).not.toThrow();
    expect(statSync(file).isDirectory()).toBe(true);
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });

  it("padrões de máscara acima do limite do canal são cortados", () => {
    const patterns = [...Array.from({ length: 52 }, (_, i) => `p${i}`), "x".repeat(501)];
    writeFileSync(file, JSON.stringify({ version: 1, folders: [], secretPatterns: patterns }));
    const log: string[] = [];
    const kept = FolderStore.load(file, (m) => log.push(m)).secretPatterns();
    expect(kept).toEqual(patterns.slice(0, 50));
    expect(log).toHaveLength(1);
    writeFileSync(file, JSON.stringify({ version: 1, folders: [], secretPatterns: ["x".repeat(501), "ok"] }));
    expect(FolderStore.load(file).secretPatterns()).toEqual(["ok"]);
  });

  it("entradas editadas à mão que quebram as regras saem ao carregar", () => {
    const good = makeDir("boa");
    const folders = [
      { alias: "boa", path: good },
      { alias: "ponto", path: join(dir, "a;b") },
      { alias: "boa", path: makeDir("outra") },
      { alias: "copia", path: good },
      { alias: "Ruim", path: makeDir("ruim") },
      { alias: "rel", path: "relativo/pasta" },
    ];
    writeFileSync(file, JSON.stringify({ version: 1, folders, secretPatterns: [] }));
    const log: string[] = [];
    const store = FolderStore.load(file, (m) => log.push(m));
    // O ; só atrapalha o Windows Terminal: no Linux a pasta "a;b" fica (#16).
    const windows = process.platform === "win32";
    expect(store.list().map((f) => f.alias)).toEqual(windows ? ["boa"] : ["boa", "ponto"]);
    expect(log).toHaveLength(windows ? 5 : 4);
  });

  it("falha ao gravar devolve o erro e mantém a lista como estava", () => {
    const store = FolderStore.load(file);
    expect(store.register(makeDir("a"), () => false, 1).ok).toBe(true);
    mkdirSync(`${file}.tmp`);
    expect(store.register(makeDir("b"), () => false, 2)).toEqual({ ok: false, error: "Não consegui salvar a lista de pastas. Tente de novo." });
    expect(store.list().map((f) => f.alias)).toEqual(["a"]);
  });
});
