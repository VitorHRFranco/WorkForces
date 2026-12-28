import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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

describe("ProfileStore", () => {
  it("sem arquivo, não há aparência", () => {
    expect(new ProfileStore(file).appearance()).toBeNull();
  });

  it("a aparência gravada volta num store novo", () => {
    new ProfileStore(file).setAppearance(LEGACY[2]!);
    expect(new ProfileStore(file).appearance()).toEqual(LEGACY[2]);
  });

  it("o personagem salvo antes dos olhos e dos chapéus volta completo", () => {
    const { eyes: _eyes, hat: _hat, ...old } = LEGACY[2]!;
    writeFileSync(file, JSON.stringify({ appearance: old }));
    expect(new ProfileStore(file).appearance()).toEqual({ ...old, eyes: "Blue", hat: null });
  });

  it.each(["{", '{"appearance": {"v": 99}}', "[]"])("conteúdo inválido (%s) dá null", (text) => {
    writeFileSync(file, text);
    expect(new ProfileStore(file).appearance()).toBeNull();
  });

  it("não sobra arquivo temporário", () => {
    new ProfileStore(file).setAppearance(LEGACY[0]!);
    expect(readdirSync(dir)).toEqual(["profile.json"]);
  });
});

describe("ProfileStore — nome", () => {
  it("o nome gravado volta sem apagar a aparência nem o idioma", () => {
    const store = new ProfileStore(file);
    store.setAppearance(LEGACY[2]!);
    store.setLanguage("en");
    store.setName("Ana");
    const again = new ProfileStore(file);
    expect(again.name()).toBe("Ana");
    expect(again.appearance()).toEqual(LEGACY[2]);
    expect(again.language()).toBe("en");
  });

  it("nome editado à mão fora da regra conta como sem nome", () => {
    for (const name of ["Ana Silva", "", 42, "a"]) {
      writeFileSync(file, JSON.stringify({ name }));
      expect(new ProfileStore(file).name()).toBeNull();
    }
    expect(new ProfileStore(join(dir, "nao-existe.json")).name()).toBeNull();
  });
});

describe("ProfileStore — animações (#81)", () => {
  it("ligadas por padrão; desligar fica gravado sem apagar o resto", () => {
    const store = new ProfileStore(file);
    expect(store.animations()).toBe(true);
    store.setAppearance(LEGACY[1]!);
    store.setAnimations(false);
    const again = new ProfileStore(file);
    expect(again.animations()).toBe(false);
    expect(again.appearance()).toEqual(LEGACY[1]);
  });
});

describe("ProfileStore: zoom do escritório (#138)", () => {
  it("2 por padrão; guarda qualquer tamanho de 1 a 4 sem apagar o resto, e um valor estranho volta a 2", () => {
    const store = new ProfileStore(file);
    expect(store.zoom()).toBe(2);
    store.setAppearance(LEGACY[1]!);
    store.setZoom(1.4641);
    const again = new ProfileStore(file);
    expect(again.zoom()).toBe(1.46);
    expect(again.appearance()).toEqual(LEGACY[1]);
    for (const strange of [0, 9, "3", null]) {
      writeFileSync(file, JSON.stringify({ zoom: strange }));
      expect(new ProfileStore(file).zoom()).toBe(2);
    }
  });
});

describe("ProfileStore — aceleração por GPU (#94)", () => {
  it("ligada por padrão; desligar fica gravado sem apagar o resto", () => {
    const store = new ProfileStore(file);
    expect(store.gpu()).toBe(true);
    store.setAppearance(LEGACY[1]!);
    store.setGpu(false);
    const again = new ProfileStore(file);
    expect(again.gpu()).toBe(false);
    expect(again.appearance()).toEqual(LEGACY[1]);
  });
});

describe("ProfileStore — avisos dos agentes (#72)", () => {
  it("mostrar os PRs aos colegas é desligado por padrão (#120)", () => {
    const store = new ProfileStore(file);
    expect(store.sharePrs()).toBe(false);
    store.setSharePrs(true);
    expect(new ProfileStore(file).sharePrs()).toBe(true);
  });

  it("mostrar no Discord é desligado até a pessoa dizer sim, e a pergunta só cabe a quem nunca escolheu (#161)", () => {
    const store = new ProfileStore(file);
    expect([store.discord(), store.discordChosen()]).toEqual([false, false]);
    writeFileSync(file, "{quebrado");
    expect([store.discord(), store.discordChosen()]).toEqual([false, false]);
    writeFileSync(file, JSON.stringify({ discord: "sim", name: "ana" }));
    expect([store.discord(), store.discordChosen()]).toEqual([false, false]);
    store.setDiscord(false);
    expect([new ProfileStore(file).discord(), new ProfileStore(file).discordChosen()]).toEqual([false, true]);
    store.setDiscord(true);
    expect([new ProfileStore(file).discord(), new ProfileStore(file).discordChosen()]).toEqual([true, true]);
    expect(new ProfileStore(file).name()).toBe("ana");
  });

  it("ligados por padrão; desligar fica gravado sem apagar o resto", () => {
    const store = new ProfileStore(file);
    expect(store.agentAlerts()).toBe(true);
    store.setAppearance(LEGACY[1]!);
    store.setAgentAlerts(false);
    const again = new ProfileStore(file);
    expect(again.agentAlerts()).toBe(false);
    expect(again.appearance()).toEqual(LEGACY[1]);
  });
});

describe("ProfileStore: a versão cujas novidades a pessoa viu (#137)", () => {
  it("sem nada gravado, null; gravada, volta sem apagar o resto", () => {
    const store = new ProfileStore(file);
    expect(store.newsSeen()).toBeNull();
    store.setAppearance(LEGACY[1]!);
    store.setNewsSeen("0.5.0");
    const again = new ProfileStore(file);
    expect(again.newsSeen()).toBe("0.5.0");
    expect(again.appearance()).toEqual(LEGACY[1]);
  });

  it("voltar para uma versão antiga não diminui a vista", () => {
    const store = new ProfileStore(file);
    store.setNewsSeen("0.10.0");
    store.setNewsSeen("0.9.0");
    expect(store.newsSeen()).toBe("0.10.0");
    store.setNewsSeen("0.10.1-ci");
    expect(store.newsSeen()).toBe("0.10.1-ci");
  });

  it("valor estranho no arquivo conta como ausente", () => {
    for (const newsSeen of ["", "nova", "0.5", "v0.5.0", 5, null, ["0.5.0"]]) {
      writeFileSync(file, JSON.stringify({ newsSeen }));
      expect(new ProfileStore(file).newsSeen(), JSON.stringify(newsSeen)).toBeNull();
    }
  });
});
