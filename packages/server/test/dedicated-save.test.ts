import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { updateServerJson } from "../src/dedicated-config.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-dedicado-save-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("o console grava só o campo que mudou (#45)", () => {
  it("relê o arquivo: edições feitas depois de subir e campos extras ficam", () => {
    writeFileSync(join(dir, "server.json"), JSON.stringify({ name: null, port: 4700, officePassword: null, admins: [], dataDir: "data", _comment: "meu servidor" }));
    updateServerJson(dir, { admins: ["ana"] });
    expect(JSON.parse(readFileSync(join(dir, "server.json"), "utf8"))).toEqual({ name: null, port: 4700, officePassword: null, admins: ["ana"], dataDir: "data", _comment: "meu servidor" });
  });

  it("arquivo que não se lê mais: recusa gravar e diz por quê, sem sobrescrever", () => {
    writeFileSync(join(dir, "server.json"), "{ quebrado");
    expect(() => updateServerJson(dir, { officePassword: "x" })).toThrow("server.json no longer parses");
    expect(readFileSync(join(dir, "server.json"), "utf8")).toBe("{ quebrado");
  });
});
