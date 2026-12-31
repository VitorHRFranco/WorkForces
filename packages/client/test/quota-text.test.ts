import type { AiQuota, QuotaAnswer } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { setLang } from "../src/i18n";
import { QuotaTip, nextReset, quotaMeters, quotaRows } from "../src/office/quota-text";

// Sábado, 19/12/2026, 15:00 no horário local.
const NOW = new Date(2026, 11, 19, 15, 0).getTime();
const at = (day: number, hour: number, month = 11) => new Date(month === 0 ? 2027 : 2026, month, day, hour, 10).getTime();
const answer = (windows: AiQuota["groups"][number]["windows"], name: "gemini" | "third-party" | null = null): QuotaAnswer => ({ pending: false, quota: { readAt: NOW, groups: [{ name, windows }] } });

describe("o texto da cota (#92)", () => {
  afterEach(() => setLang("pt-BR"));

  it("diz quanto resta e quando renova: hoje a hora, na semana o dia, depois a data", () => {
    setLang("pt-BR");
    const rows = quotaRows(
      answer([
        { minutes: 300, left: 55, resetsAt: at(19, 17) },
        { minutes: 10_080, left: 46.6, resetsAt: at(20, 23) },
        { minutes: 43_200, left: 99, resetsAt: at(16, 9, 0) },
        { minutes: 60, left: 0, resetsAt: null },
      ]),
      NOW,
    );
    expect(rows).toEqual([{ title: null, lines: ["5 horas: restam 55% · renova 17:10", "Semana: restam 47% · renova dom. 23:10", "30 dias: restam 99% · renova 16/01", "1 hora: restam 0%"] }]);
  });

  it("no mesmo dia da semana que vem, mostra a data, e não o dia de hoje", () => {
    setLang("pt-BR");
    expect(quotaRows(answer([{ minutes: 10_080, left: 100, resetsAt: at(26, 9) }]), NOW)[0]!.lines[0]).toBe("Semana: restam 100% · renova 26/12");
  });

  it("uma janela que renovou depois da leitura some, e o painel sabe quando reler", () => {
    setLang("pt-BR");
    const read = answer([{ minutes: 300, left: 10, resetsAt: NOW + 1_000 }, { minutes: 10_080, left: 60, resetsAt: null }]);
    expect(nextReset(read, NOW)).toBe(1_000);
    expect(quotaRows(read, NOW + 1_000)).toEqual([{ title: null, lines: ["Semana: restam 60%"] }]);
    expect(nextReset(read, NOW + 1_000)).toBeNull();
    expect(quotaRows(answer([{ minutes: 300, left: 10, resetsAt: NOW }]), NOW)[0]!.lines).toEqual(["Lendo a cota…"]);
  });

  it("em inglês, com o nome do grupo de modelos", () => {
    setLang("en");
    const [row] = quotaRows(answer([{ minutes: 10_080, left: 50, resetsAt: null }], "third-party"), NOW);
    expect(row).toEqual({ title: "Claude and GPT", lines: ["Week: 50% left"] });
  });

  it("no painel, cada janela vem em partes: o nome, quanto resta, quando renova, e o aperto quando está acabando", () => {
    setLang("pt-BR");
    const windows = [
      { minutes: 300, left: 55.4, resetsAt: at(19, 17) },
      { minutes: 10_080, left: 25, resetsAt: null },
      { minutes: 60, left: 10, resetsAt: null },
    ];
    expect(quotaMeters(answer(windows, "gemini"), NOW)).toEqual([
      {
        title: "Modelos Gemini",
        meters: [
          { name: "5 horas", left: 55, level: "ok", resets: "renova 17:10", text: "5 horas: restam 55% · renova 17:10" },
          { name: "Semana", left: 25, level: "low", resets: null, text: "Semana: restam 25%" },
          { name: "1 hora", left: 10, level: "end", resets: null, text: "1 hora: restam 10%" },
        ],
      },
    ]);
    expect(quotaMeters({ quota: null, pending: true }, NOW)).toBeNull();
  });

  it("sem cota: antes da primeira resposta, e quando não há o que mostrar", () => {
    setLang("pt-BR");
    expect(quotaRows({ quota: null, pending: true }, NOW)[0]!.lines).toEqual(["A cota aparece depois da primeira resposta."]);
    expect(quotaRows({ quota: null, pending: false }, NOW)[0]!.lines).toEqual(["Sem cota para mostrar."]);
  });

  it("QuotaTip: pergunta uma vez com o mouse parado, mostra a resposta, e some num agente que não sabe dizer", async () => {
    setLang("pt-BR");
    let now = NOW;
    let asks = 0;
    let reply: QuotaAnswer | null = answer([{ minutes: 300, left: 10, resetsAt: null }], "gemini");
    const tip = new QuotaTip(
      async () => {
        asks++;
        return reply;
      },
      () => now,
    );
    // Uma resposta rápida não pisca "Lendo a cota…".
    expect(tip.text("a")).toBeNull();
    now += 500;
    expect(tip.text("a")).toBe("Lendo a cota…");
    await Promise.resolve();
    await Promise.resolve();
    for (let frame = 0; frame < 60; frame++) expect(tip.text("a")).toBe("Modelos Gemini\n5 horas: restam 10%");
    expect(asks).toBe(1);
    reply = null;
    now += 10_000;
    // Enquanto pergunta de novo, continua mostrando o que sabia.
    expect(tip.text("a")).toBe("Modelos Gemini\n5 horas: restam 10%");
    await Promise.resolve();
    await Promise.resolve();
    expect(tip.text("a")).toBeNull();
    expect(asks).toBe(2);
  });
});
