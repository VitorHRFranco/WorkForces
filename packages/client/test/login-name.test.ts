import type { CurrentOffice } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { loginName } from "../src/pages/login-name";

const office = (userName: string | null): CurrentOffice => ({ id: "x", url: "https://e.exemplo", host: "e.exemplo", name: null, userName, loggedIn: false, sessionExpired: true, certificateChanged: false, hosted: false });

describe("loginName", () => {
  it("a conta lembrada daquele escritório vem antes do nome do perfil (sessão vencida depois de trocar o nome)", () => {
    expect(loginName(office("ana"), "Chefe")).toBe("ana");
  });

  it("sem conta lembrada, o nome do perfil; sem nenhum, null", () => {
    expect(loginName(office(null), "Chefe")).toBe("Chefe");
    expect(loginName(office(null), null)).toBeNull();
  });
});

describe("loginNames", () => {
  it("a conta lembrada e, se ela falhar, o nome do perfil (a conta pode ter sido renomeada noutro computador)", async () => {
    const { loginNames } = await import("../src/pages/login-name");
    expect(loginNames(office("ana"), "Chefe")).toEqual(["ana", "Chefe"]);
    expect(loginNames(office("ana"), "ana")).toEqual(["ana"]);
    expect(loginNames(office(null), "Chefe")).toEqual(["Chefe"]);
    expect(loginNames(office("ana"), null)).toEqual(["ana"]);
    expect(loginNames(office(null), null)).toEqual([]);
  });
});
