import { describe, expect, it } from "vitest";
import { allowPermission } from "../src/page/permissions.js";

describe("permissões da página (#89)", () => {
  it("só o microfone, e só da página do app", () => {
    expect(allowPermission("media", ["audio"], true)).toBe(true);
    expect(allowPermission("media", ["audio"], false)).toBe(false);
  });

  it("câmera, câmera com microfone, sem dizer o quê e qualquer outra são negadas", () => {
    for (const types of [["video"], ["audio", "video"], ["unknown"], [], undefined]) expect(allowPermission("media", types, true), String(types)).toBe(false);
    for (const permission of ["notifications", "geolocation", "display-capture", "clipboard-read", "openExternal", "midi"]) expect(allowPermission(permission, undefined, true), permission).toBe(false);
  });

  it("tela cheia, só da página do app (#118)", () => {
    expect(allowPermission("fullscreen", undefined, true)).toBe(true);
    expect(allowPermission("fullscreen", undefined, false)).toBe(false);
  });

  it("escrever texto na área de transferência, só a página do app; ler, ninguém (#170)", () => {
    expect(allowPermission("clipboard-sanitized-write", undefined, true)).toBe(true);
    expect(allowPermission("clipboard-sanitized-write", undefined, false)).toBe(false);
    expect(allowPermission("clipboard-read", undefined, true)).toBe(false);
  });

  it("a tela só depois de a pessoa escolher o que mostrar, e nunca a câmera junto (#118)", () => {
    expect(allowPermission("media", [], true, () => true)).toBe(true);
    expect(allowPermission("display-capture", undefined, true, () => true)).toBe(true);
    expect(allowPermission("media", [], false, () => true)).toBe(false);
    for (const types of [["video"], ["audio", "video"], undefined]) expect(allowPermission("media", types, true, () => true), String(types)).toBe(false);
  });
});
