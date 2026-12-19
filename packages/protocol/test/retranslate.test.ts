import { describe, expect, it } from "vitest";
import { retranslate, translate } from "../src/index.js";

describe("retranslate (#41)", () => {
  it("texto fixo de uma mensagem passa para o outro idioma", () => {
    expect(retranslate(translate("pt-BR", "app.main.exportTitle"), "en")).toBe("Export diagnostics");
    expect(retranslate("Export diagnostics", "pt-BR")).toBe("Exportar diagnóstico");
  });

  it("mensagem com variáveis leva as mesmas variáveis", () => {
    const pt = translate("pt-BR", "app.host.portInUse", { port: 4600 });
    expect(retranslate(pt, "en")).toBe("Port 4600 is taken by another program.");
    expect(retranslate(retranslate(pt, "en"), "pt-BR")).toBe(pt);
  });

  it("no mesmo idioma, o texto fica igual", () => {
    const en = translate("en", "app.join.unreachable", { host: "1.2.3.4:4600" });
    expect(retranslate(en, "en")).toBe(en);
  });

  it("texto que não é de nenhuma mensagem volta como veio", () => {
    expect(retranslate("algo que o servidor disse", "en")).toBe("algo que o servidor disse");
  });
});
