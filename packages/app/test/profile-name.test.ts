import { describe, expect, it } from "vitest";
import { initialProfileName } from "../src/profile-name.js";
import type { StoredOffice } from "../src/offices/store.js";

const office = (id: string, userName: string | null): StoredOffice => ({ id, url: `https://${id}.exemplo`, userName, session: null, bridgeToken: null, pin: null, anchor: null, name: null });

describe("initialProfileName", () => {
  it("o nome da conta do último escritório usado", () => {
    expect(initialProfileName([office("a", "bia"), office("b", "ana")], "b")).toBe("ana");
  });

  it("sem nome no último, o primeiro nome válido dos outros", () => {
    expect(initialProfileName([office("a", "a b"), office("b", null), office("c", "bia")], "b")).toBe("bia");
  });

  it("nenhum nome válido, ou nenhum escritório: null", () => {
    expect(initialProfileName([office("a", "a b"), office("b", null)], "a")).toBeNull();
    expect(initialProfileName([], null)).toBeNull();
  });
});
