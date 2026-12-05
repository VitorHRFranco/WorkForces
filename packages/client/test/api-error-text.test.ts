import { afterEach, describe, expect, it } from "vitest";
import { ApiError, errorText } from "../src/api";
import { setLang } from "../src/i18n";

describe("errorText (#39)", () => {
  afterEach(() => setLang("en"));

  it("traduz pelo código que o servidor manda", () => {
    setLang("pt-BR");
    expect(errorText(new ApiError(401, "invalid name or password", "bad-login"))).toBe("nome ou senha inválidos");
    setLang("en");
    expect(errorText(new ApiError(401, "invalid name or password", "bad-login"))).toBe("invalid name or password");
  });

  it("sem código (servidor de antes do #39), mostra o texto que veio", () => {
    setLang("pt-BR");
    expect(errorText(new ApiError(410, "convite inválido ou expirado"))).toBe("convite inválido ou expirado");
  });

  it("sem resposta, diz que não falou com o escritório", () => {
    setLang("pt-BR");
    expect(errorText(new TypeError("fetch failed"))).toBe("não consegui falar com o escritório");
  });
});
