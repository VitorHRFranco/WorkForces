import { describe, expect, it } from "vitest";
import { displayName, hostOf, ipFieldValue, joinAddress, splitAddress } from "../src/address";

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

describe("ipFieldValue", () => {
  it("digitando, o texto fica como está (digitar ip:porta não perde o dois-pontos nem joga a porta no IP)", () => {
    expect(ipFieldValue("10.0.0.5:", "type")).toEqual({ ip: "10.0.0.5:", port: null });
    expect(ipFieldValue("[:", "type")).toEqual({ ip: "[:", port: null });
  });

  it("colando ou saindo do campo, separa IP e porta", () => {
    expect(ipFieldValue("https://10.0.0.5:4700/", "paste")).toEqual({ ip: "10.0.0.5", port: "4700" });
    expect(ipFieldValue("10.0.0.5:4700", "blur")).toEqual({ ip: "10.0.0.5", port: "4700" });
    expect(ipFieldValue("escritorio.exemplo", "blur")).toEqual({ ip: "escritorio.exemplo", port: null });
  });
});

describe("http:// explícito (servidor sem criptografia no próprio computador)", () => {
  it("fica no campo IP e no endereço montado; https:// some, porque é o padrão", () => {
    expect(ipFieldValue("http://localhost:4600", "blur")).toEqual({ ip: "http://localhost", port: "4600" });
    expect(joinAddress("http://localhost", "4600")).toBe("http://localhost:4600");
    expect(ipFieldValue("https://10.0.0.5:4700", "paste")).toEqual({ ip: "10.0.0.5", port: "4700" });
  });
});
