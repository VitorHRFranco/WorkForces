import { API_ERROR_CODES, CATALOGS } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { apiError } from "../src/http/api-errors.js";

describe("erros da API (#39)", () => {
  it("cada código tem texto em inglês no corpo, e o app tem a tradução dele", () => {
    for (const code of API_ERROR_CODES) {
      const body = apiError(code);
      expect(body.code).toBe(code);
      expect(body.error).toMatch(/^[\x20-\x7e]+$/);
      expect(CATALOGS["pt-BR"][`server.${code}` as keyof (typeof CATALOGS)["en"]], code).toBeTruthy();
    }
  });

  it("o texto pode levar um detalhe (a origem certa)", () => {
    expect(apiError("origin", { origin: "https://x.exemplo" }).error).toContain("https://x.exemplo");
  });
});
