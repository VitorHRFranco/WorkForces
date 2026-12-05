import { describe, expect, it } from "vitest";
import { displayName, hostOf, joinAddress, splitAddress } from "../src/address";

describe("splitAddress", () => {
  it.each([
    ["https://10.0.0.5:4700/", "10.0.0.5", "4700"],
    [" 10.0.0.5:4700 ", "10.0.0.5", "4700"],
    ["escritorio.exemplo", "escritorio.exemplo", ""],
    ["[::1]:4600", "[::1]", "4600"],
    ["10.0.0.5", "10.0.0.5", ""],
    ["https://escritorio.exemplo/office?x=1", "escritorio.exemplo", ""],
  ])("%s → IP %s e porta %s", (text, ip, port) => {
    expect(splitAddress(text)).toEqual({ ip, port });
  });
});

describe("joinAddress", () => {
  it("sem porta, usa a 4600; tira os espaços", () => {
    expect(joinAddress("10.0.0.5", "")).toBe("10.0.0.5:4600");
    expect(joinAddress(" 10.0.0.5 ", " 4700 ")).toBe("10.0.0.5:4700");
  });
});

describe("displayName e hostOf", () => {
  it("o nome do escritório, ou o host:porta sem nome", () => {
    expect(displayName({ name: null, host: "a:1" })).toBe("a:1");
    expect(displayName({ name: "Loja", host: "a:1" })).toBe("Loja");
  });

  it("o host:porta de uma origem, sem o esquema", () => {
    expect(hostOf("https://192.168.0.10:4601")).toBe("192.168.0.10:4601");
  });
});
