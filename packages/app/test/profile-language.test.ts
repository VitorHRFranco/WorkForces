import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEGACY } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProfileStore } from "../src/profile.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-profile-"));
  file = join(dir, "profile.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("o idioma no perfil", () => {
  it("guardar o idioma não apaga a aparência, e o contrário também", () => {
    const store = new ProfileStore(file);
    store.setAppearance(LEGACY[0]!);
    store.setLanguage("pt-BR");
    expect(store.appearance()).toEqual(LEGACY[0]);
    expect(store.language()).toBe("pt-BR");
    store.setAppearance(LEGACY[1]!);
    expect(store.language()).toBe("pt-BR");
  });

  it("sem escolha, ou com um valor que não é idioma, dá null", () => {
    expect(new ProfileStore(file).language()).toBeNull();
    writeFileSync(file, JSON.stringify({ language: "fr" }));
    expect(new ProfileStore(file).language()).toBeNull();
  });
});
