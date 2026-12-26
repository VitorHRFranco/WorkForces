import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SERVER_JSON, configFromServerJson, loadServerJson, planTooSmallText, saveServerJson } from "../src/dedicated-config.js";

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
    expect(DEFAULT_SERVER_JSON).toEqual({ name: null, port: 4600, officePassword: null, admins: [], dataDir: "data", plan: "classic", look: "corporate", floor: null });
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

  it("lê o que a pessoa escreveu; num arquivo de antes das plantas, o escritório fica como era (#126)", () => {
    const old = { name: "Loja", port: 4700, officePassword: "segredo", admins: ["ana"], dataDir: "dados" };
    writeFileSync(file(), JSON.stringify(old));
    expect(loadServerJson(dir)).toEqual({ ok: true, created: false, json: { ...old, plan: "classic", look: "cozy", floor: null } });
    writeFileSync(file(), JSON.stringify({ ...old, plan: "rooms", look: "studio", floor: "wood" }));
    expect(loadServerJson(dir)).toEqual({ ok: true, created: false, json: { ...old, plan: "rooms", look: "studio", floor: "wood" } });
  });

  it.each([
    [{ plan: "grande" }, "plan: use classic, compact, open or rooms"],
    [{ look: "gamer" }, "look: use corporate, studio or cozy"],
    [{ floor: "grama" }, "floor: use carpet-gray, carpet-blue, concrete, porcelain, wood or null"],
  ])("planta, visual ou piso que não existe (%o): o erro lista os que valem (#126)", (field, message) => {
    writeFileSync(file(), JSON.stringify({ ...DEFAULT_SERVER_JSON, ...field }));
    expect(loadServerJson(dir)).toEqual({ ok: false, error: `invalid server.json: ${message}` });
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
    const config = configFromServerJson(dir, { ...DEFAULT_SERVER_JSON, name: "Loja", port: 4700, officePassword: "segredo", admins: ["Ana"], dataDir: "dados" });
    expect(config).toMatchObject({ port: 4700, host: "0.0.0.0", tls: "self-signed", dataDir: join(dir, "dados"), officeName: "Loja", officePassword: "segredo" });
    expect(config.publicUrl.origin).toBe("https://localhost:4700");
    expect([...config.admins]).toEqual(["ana"]);
  });

  it("abre o mapa da planta e do visual, com o piso escolhido: o do pacote, ao lado do servidor, ou o do repositório (#126)", () => {
    const rooms = { ...DEFAULT_SERVER_JSON, plan: "rooms", look: "studio" } as const;
    expect(configFromServerJson(dir, rooms).mapFile.replace(/\\/g, "/")).toMatch(/assets\/map\/rooms-studio\.tmj$/);
    // O piso com que o visual já começa não precisa de troca.
    expect((["wood", "concrete", null] as const).map((floor) => configFromServerJson(dir, { ...rooms, floor }).floor)).toEqual(["wood", null, null]);
    mkdirSync(join(dir, "map"));
    writeFileSync(join(dir, "map", "rooms-studio.tmj"), "{}");
    expect(configFromServerJson(dir, rooms, join(dir, "server.mjs")).mapFile).toBe(join(dir, "map", "rooms-studio.tmj"));
  });

  it("numa planta em que não cabe todo mundo, o motivo diz a planta e o que fazer (#126)", () => {
    expect(planTooSmallText("compact", { people: 6, desks: 4 })).toBe('the floor plan "compact" has 4 desks, but 6 people have one; choose a bigger plan or kick who no longer uses the office');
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
