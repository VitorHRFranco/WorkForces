import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEGACY } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProfileStore } from "../src/profile.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-profile-desk-"));
  file = join(dir, "profile.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("ProfileStore: estilo da mesa (#63)", () => {
  const style = { v: 1, desk: "black", laptop: "light", plant: "bromeliad", toy: "duck" } as const;

  it("sem escolha, null; gravado, volta num store novo", () => {
    expect(new ProfileStore(file).deskStyle()).toBeNull();
    new ProfileStore(file).setDeskStyle(style);
    expect(new ProfileStore(file).deskStyle()).toEqual(style);
  });

  it("gravar o estilo não apaga o nome nem a aparência", () => {
    const store = new ProfileStore(file);
    store.setAppearance(LEGACY[2]!);
    store.setName("ana");
    store.setDeskStyle(style);
    expect(store.appearance()).toEqual(LEGACY[2]);
    expect(store.name()).toBe("ana");
    expect(JSON.parse(readFileSync(file, "utf8")).deskStyle).toEqual(style);
  });

  it("estilo inválido no arquivo (de um app mais novo ou editado à mão) dá null", () => {
    writeFileSync(file, JSON.stringify({ deskStyle: { v: 1, desk: "pink", laptop: "dark", plant: "none" } }));
    expect(new ProfileStore(file).deskStyle()).toBeNull();
  });
});
