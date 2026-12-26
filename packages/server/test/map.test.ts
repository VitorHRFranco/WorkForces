import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseOfficeMap } from "@workforces/protocol";
import { createAccountServices } from "../src/accounts/index.js";
import { openDb } from "../src/db.js";
import { PlanTooSmallError, createServer } from "../src/server.js";
import { REPO_MAP, createUser, testConfig } from "./helpers/setup.js";

const dirs: string[] = [];
const tempDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

const quiet = { dbFile: ":memory:", log: () => {} };

describe("mapa do escritório", () => {
  it("serve o mapa e a imagem do tileset, e nada mais da pasta do mapa", async () => {
    const { app } = createServer(testConfig(), quiet);
    const tmj = await app.inject({ method: "GET", url: "/map/map.tmj" });
    expect(tmj.statusCode).toBe(200);
    expect(tmj.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(tmj.body).tilesets[0].image).toBe("office.png");
    const png = await app.inject({ method: "GET", url: "/map/office.png" });
    expect(png.statusCode).toBe(200);
    expect(png.headers["content-type"]).toBe("image/png");
    expect(png.rawPayload.subarray(1, 4).toString("latin1")).toBe("PNG");
    for (const url of ["/map/office.tmj", "/map/CREDITS.md", "/map/..%2f..%2fpackage.json", "/map/%2e%2e%2fCREDITS.md", "/map/"]) {
      const response = await app.inject({ method: "GET", url });
      expect(response.statusCode, url).toBe(404);
    }
    await app.close();
  });

  it("um mapa que o escritório não sabe usar impede o servidor de subir, com o motivo", async () => {
    const dir = tempDir("wf-map-");
    const office = JSON.parse(readFileSync(REPO_MAP, "utf8"));
    writeFileSync(join(dir, "externo.tmj"), JSON.stringify({ ...office, tilesets: [{ firstgid: 1, source: "kenney.tsx" }] }));
    writeFileSync(join(dir, "quebrado.tmj"), "{");
    writeFileSync(join(dir, "sem-imagem.tmj"), JSON.stringify(office));
    writeFileSync(join(dir, "bmp.tmj"), JSON.stringify({ ...office, tilesets: [{ ...office.tilesets[0], image: "tiles.bmp" }] }));
    const start = (file: string) => () => createServer(testConfig({ mapFile: join(dir, file) }), quiet);
    expect(start("externo.tmj")).toThrow(/invalid map.*external tilesets/);
    expect(start("quebrado.tmj")).toThrow(/not valid JSON/);
    expect(start("nao-existe.tmj")).toThrow(/couldn't read the map/);
    expect(start("sem-imagem.tmj")).toThrow(/tileset image not found: office.png/);
    expect(start("bmp.tmj")).toThrow(/png, webp, gif or jpg/);
    copyFileSync(join(REPO_MAP, "..", "office.png"), join(dir, "office.png"));
    const { app } = start("sem-imagem.tmj")();
    await app.close();
  });

  it("com um piso escolhido, serve o mapa já com ele; num mapa próprio, o piso não mexe (#126)", async () => {
    const floorOf = async (mapFile: string, floor: "carpet-blue" | null) => {
      const { app } = createServer(testConfig({ mapFile, floor }), quiet);
      const { body } = await app.inject({ method: "GET", url: "/map/map.tmj" });
      await app.close();
      return JSON.parse(body).layers.find((layer: { name: string }) => layer.name === "floor").data as number[];
    };
    const plain = await floorOf(REPO_MAP, null);
    const blue = await floorOf(REPO_MAP, "carpet-blue");
    expect(blue).toHaveLength(plain.length);
    expect(blue).not.toEqual(plain);
    const dir = tempDir("wf-map-own-");
    const { properties: _, ...own } = JSON.parse(readFileSync(REPO_MAP, "utf8"));
    writeFileSync(join(dir, "proprio.tmj"), JSON.stringify(own));
    copyFileSync(join(REPO_MAP, "..", "office.png"), join(dir, "office.png"));
    expect(await floorOf(join(dir, "proprio.tmj"), "carpet-blue")).toEqual(plain);
  });

  it("ao trocar de planta, ninguém fica sem mesa; onde não cabe todo mundo, o servidor não sobe (#126)", async () => {
    const dbFile = join(tempDir("wf-plan-"), "workforces.db");
    const compact = testConfig({ mapFile: join(REPO_MAP, "..", "compact-corporate.tmj") });
    const db = openDb(dbFile);
    const accounts = createAccountServices(db, Date.now);
    const eight = parseOfficeMap(JSON.parse(readFileSync(REPO_MAP, "utf8"))).desks.map((desk) => desk.id);
    for (const [i, name] of ["ana", "bia", "caio", "duda", "eva"].entries()) accounts.desks.claim((await createUser(accounts, name)).id, eight[i + 3]!, eight);
    db.close();
    let refused: unknown;
    try {
      createServer(compact, { ...quiet, dbFile });
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(PlanTooSmallError);
    expect(refused).toMatchObject({ people: 5, desks: 4, message: "the map has 4 desks, but 5 people have one; choose a bigger one or kick who no longer uses the office" });
    // Recusou sem mudar nada, e soltou o banco: na planta de antes, cada um está na sua mesa.
    const before = createServer(testConfig(), { ...quiet, dbFile });
    expect([...before.accounts.desks.owners()].map(([desk, { name }]) => [desk, name]).sort()).toEqual([["mesa-4", "ana"], ["mesa-5", "bia"], ["mesa-6", "caio"], ["mesa-7", "duda"], ["mesa-8", "eva"]]);
    before.accounts.desks.release(before.accounts.users.byNameIncludingDisabled("eva")!.id);
    await before.app.close();
    const after = createServer(compact, { ...quiet, dbFile });
    expect(after.world.desks().map((desk) => desk.ownerName)).toEqual(["bia", "caio", "duda", "ana"]);
    await after.app.close();
  });

  it("aceita .tmj com BOM no início", async () => {
    const dir = tempDir("wf-map-bom-");
    const office = JSON.parse(readFileSync(REPO_MAP, "utf8"));
    writeFileSync(join(dir, "bom.tmj"), "\uFEFF" + JSON.stringify(office));
    copyFileSync(join(REPO_MAP, "..", "office.png"), join(dir, "office.png"));
    const { app } = createServer(testConfig({ mapFile: join(dir, "bom.tmj") }), quiet);
    await app.close();
  });
});
