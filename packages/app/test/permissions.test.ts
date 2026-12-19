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
});
