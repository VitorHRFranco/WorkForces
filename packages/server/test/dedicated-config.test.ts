import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SERVER_JSON, configFromServerJson, loadServerJson, saveServerJson } from "../src/dedicated-config.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-dedicado-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const file = () => join(dir, "server.json");

describe("server.json do servidor dedicado (#45)", () => {
  it("sem arquivo, cria o padrão (2 espaços e quebra de linha no fim) e devolve ele", () => {
    const result = loadServerJson(dir);
    expect(result).toEqual({ ok: true, json: DEFAULT_SERVER_JSON, created: true });
    expect(readFileSync(file(), "utf8")).toBe(`${JSON.stringify(DEFAULT_SERVER_JSON, null, 2)}\n`);
    expect(DEFAULT_SERVER_JSON).toEqual({ name: null, port: 4600, officePassword: null, admins: [], dataDir: "data" });
  });

  it("pasta onde não dá para criar o server.json: o erro diz o que fazer, sem exceção solta", () => {
    const result = loadServerJson(join(dir, "nao-existe"));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/^couldn't create server\.json in .*run the server from a folder you can write to$/);
  });

  it("grava sem deixar o arquivo temporário para trás", () => {
    saveServerJson(dir, DEFAULT_SERVER_JSON);
    expect(() => readFileSync(`${file()}.tmp`)).toThrow();
  });

  it("lê o que a pessoa escreveu", () => {
    writeFileSync(file(), JSON.stringify({ name: "Loja", port: 4700, officePassword: "segredo", admins: ["ana"], dataDir: "dados" }));
    expect(loadServerJson(dir)).toEqual({ ok: true, created: false, json: { name: "Loja", port: 4700, officePassword: "segredo", admins: ["ana"], dataDir: "dados" } });
  });

  it.each([
    ["{ quebrado", "server.json"],
    [JSON.stringify({ ...DEFAULT_SERVER_JSON, port: "x" }), "port"],
    [JSON.stringify({ ...DEFAULT_SERVER_JSON, port: 70000 }), "port"],
    [JSON.stringify({ ...DEFAULT_SERVER_JSON, admins: "ana" }), "admins"],
    [JSON.stringify({ ...DEFAULT_SERVER_JSON, name: "a".repeat(41) }), "name"],
    [JSON.stringify({ ...DEFAULT_SERVER_JSON, dataDir: "" }), "dataDir"],
  ])("inválido (%s): erro que diz o campo, sem tocar no arquivo", (text, field) => {
    writeFileSync(file(), text);
    const result = loadServerJson(dir);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(new RegExp(`^invalid server.json: ${field.replace(".", "\\.")}`));
    expect(readFileSync(file(), "utf8")).toBe(text);
  });

  it("vira a configuração do servidor: HTTPS próprio, todas as redes, pasta dos dados relativa à do servidor", () => {
    const config = configFromServerJson(dir, { name: "Loja", port: 4700, officePassword: "segredo", admins: ["Ana"], dataDir: "dados" });
    expect(config).toMatchObject({ port: 4700, host: "0.0.0.0", tls: "self-signed", dataDir: join(dir, "dados"), officeName: "Loja", officePassword: "segredo" });
    expect(config.publicUrl.origin).toBe("https://localhost:4700");
    expect([...config.admins]).toEqual(["ana"]);
  });

  it("gravar mantém os outros campos e o formato", () => {
    saveServerJson(dir, { ...DEFAULT_SERVER_JSON, admins: ["ana"] });
    expect(readFileSync(file(), "utf8")).toBe(`${JSON.stringify({ ...DEFAULT_SERVER_JSON, admins: ["ana"] }, null, 2)}\n`);
  });
});

describe("renameAdmin", () => {
  it("troca o admin renomeado na mesma posição; quem não é admin não muda nada", async () => {
    const { renameAdmin } = await import("../src/dedicated-config.js");
    const json = { ...DEFAULT_SERVER_JSON, admins: ["bia", "Ana", "carla"] };
    expect(renameAdmin(json, "ana", "chefe")).toEqual(["bia", "chefe", "carla"]);
    expect(renameAdmin(json, "duda", "eva")).toBeNull();
  });
});
