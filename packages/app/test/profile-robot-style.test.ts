import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_ROBOT_STYLE, LEGACY } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProfileStore } from "../src/profile.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-profile-robot-"));
  file = join(dir, "profile.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("ProfileStore: estilo do robô (#75)", () => {
  const style = { v: 1, color: "red", accessory: "hat" } as const;

  it("sem escolha, null (cai no padrão); gravado, volta num store novo", () => {
    expect(new ProfileStore(file).robotStyle()).toBeNull();
    expect(new ProfileStore(file).robotStyle() ?? DEFAULT_ROBOT_STYLE).toEqual(DEFAULT_ROBOT_STYLE);
    new ProfileStore(file).setRobotStyle(style);
    expect(new ProfileStore(file).robotStyle()).toEqual(style);
  });

  it("gravar o estilo não apaga o nome, a aparência nem o estilo da mesa", () => {
    const deskStyle = { v: 1, desk: "black", laptop: "light", plant: "bromeliad", toy: "duck" } as const;
    const store = new ProfileStore(file);
    store.setAppearance(LEGACY[2]!);
    store.setName("ana");
    store.setDeskStyle(deskStyle);
    store.setRobotStyle(style);
    expect(store.appearance()).toEqual(LEGACY[2]);
    expect(store.name()).toBe("ana");
    expect(store.deskStyle()).toEqual(deskStyle);
    expect(JSON.parse(readFileSync(file, "utf8")).robotStyle).toEqual(style);
  });

  it("valor inválido no arquivo (de um app mais novo ou editado à mão) cai no padrão sem lançar", () => {
    for (const bad of [
      { v: 1, color: "gold", accessory: "none" },
      { v: 1, color: "red", accessory: "cape" },
      { v: 2, color: "red", accessory: "hat" },
      "lixo",
    ]) {
      writeFileSync(file, JSON.stringify({ robotStyle: bad }));
      const stored = new ProfileStore(file).robotStyle();
      expect(stored).toBeNull();
      expect(stored ?? DEFAULT_ROBOT_STYLE).toEqual(DEFAULT_ROBOT_STYLE);
    }
  });
});
