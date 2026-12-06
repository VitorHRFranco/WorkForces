import { describe, expect, it } from "vitest";
import { parseOfficeAddress } from "../src/links.js";
import { setAppLanguage } from "../src/i18n.js";

// Estes testes conferem as mensagens em português (o app segue o idioma escolhido; o padrão é o inglês).
setAppLanguage("pt-BR");

describe("parseOfficeAddress", () => {
  it("aceita endereço com ou sem https e fica só com a origem", () => {
    expect(parseOfficeAddress("escritorio.exemplo")).toEqual({ url: "https://escritorio.exemplo" });
    expect(parseOfficeAddress("https://escritorio.exemplo/qualquer/coisa")).toEqual({ url: "https://escritorio.exemplo" });
    expect(parseOfficeAddress("http://localhost:4600")).toEqual({ url: "http://localhost:4600" });
    expect(parseOfficeAddress("http://10.0.0.5")).toEqual({ error: expect.stringContaining("https") });
    expect(parseOfficeAddress("não é endereço")).toHaveProperty("error");
  });
});
