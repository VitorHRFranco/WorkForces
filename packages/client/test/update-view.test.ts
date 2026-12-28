import type { UpdateStatus } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { setLang } from "../src/i18n";
import { updateView } from "../src/pages/update-view";

// Os textos esperados aqui estão em português.
setLang("pt-BR");

const view = (step: UpdateStatus["step"], { percent = 100, hostOn = false } = {}) => updateView({ version: "0.7.0", step, percent }, hostOn);

describe("a barra de versão nova", () => {
  it("baixando: a linha acompanha, e ainda não há botão", () => {
    const expected = { text: "Saiu a versão 0.7.0. Baixando…", alert: false, action: null, percent: 45, closable: true };
    expect(view("downloading", { percent: 45 })).toEqual(expected);
    // O aviso do escritório só vem quando o clique vai mesmo desligá-lo.
    expect(view("downloading", { percent: 45, hostOn: true })).toEqual(expected);
  });

  it("pronta: aparece o Atualizar, e a linha some", () => {
    expect(view("ready")).toEqual({ text: "A versão 0.7.0 está pronta para instalar.", alert: false, action: "Atualizar", percent: null, closable: true });
  });

  it("pronta, com o escritório deste computador ligado: diz que ele desliga e volta", () => {
    expect(view("ready", { hostOn: true }).text).toBe(
      "A versão 0.7.0 está pronta para instalar. Ao atualizar, o seu escritório desliga por alguns segundos e volta sozinho.",
    );
  });

  it("reiniciando: sem botão e sem X", () => {
    expect(view("restarting")).toEqual({ text: "Instalando a versão 0.7.0… O app reabre sozinho.", alert: false, action: null, percent: null, closable: false });
  });

  it("o download falhou: tenta de novo", () => {
    expect(view("downloadFailed", { percent: 60 })).toEqual({
      text: "Não consegui baixar a versão 0.7.0. Confira a internet e tente de novo.",
      alert: true,
      action: "Tentar de novo",
      percent: null,
      closable: true,
    });
  });

  it("o reinício falhou: diz o que fazer", () => {
    expect(view("restartFailed")).toEqual({
      text: "Não consegui reiniciar para atualizar. Feche o WorkForces pela bandeja e abra de novo.",
      alert: true,
      action: null,
      percent: null,
      closable: true,
    });
  });
});
