import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProfileStore } from "../src/profile.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-profile-sounds-"));
  file = join(dir, "profile.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("ProfileStore: sons de interface (#65)", () => {
  it("sem escolha, ligados a 50 %; gravado, volta num store novo", () => {
    expect(new ProfileStore(file).sounds()).toEqual({ on: true, volume: 0.5 });
    new ProfileStore(file).setSounds({ on: false, volume: 0.2 });
    expect(new ProfileStore(file).sounds()).toEqual({ on: false, volume: 0.2 });
  });

  it("grava sem apagar os outros campos do perfil", () => {
    writeFileSync(file, JSON.stringify({ name: "ana", language: "pt-BR" }));
    new ProfileStore(file).setSounds({ on: true, volume: 0.8 });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ name: "ana", language: "pt-BR", sounds: { on: true, volume: 0.8 } });
  });

  it("volume fora de 0..1 é limitado ao gravar", () => {
    const store = new ProfileStore(file);
    store.setSounds({ on: true, volume: 3 });
    expect(store.sounds().volume).toBe(1);
    store.setSounds({ on: true, volume: -1 });
    expect(store.sounds().volume).toBe(0);
    store.setSounds({ on: true, volume: Number.NaN });
    expect(store.sounds().volume).toBe(0.5);
  });

  it("um arquivo mexido à mão cai no padrão campo a campo", () => {
    for (const [sounds, expected] of [
      ["sim", { on: true, volume: 0.5 }],
      [null, { on: true, volume: 0.5 }],
      [[1], { on: true, volume: 0.5 }],
      [{ on: "não", volume: 0.3 }, { on: true, volume: 0.3 }],
      [{ on: false, volume: 7 }, { on: false, volume: 0.5 }],
    ] as const) {
      writeFileSync(file, JSON.stringify({ sounds }));
      expect(new ProfileStore(file).sounds()).toEqual(expected);
    }
  });
});
