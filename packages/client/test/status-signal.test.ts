import { FEATURE_STATUS, FEATURE_TYPING } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { AWAY_AFTER_MS, STATUS_SEND_GAP_MS, StatusSender, StatusSignal, NoteKeeper, noteToResend, statusToResend } from "../src/office/status-signal";

describe("o sinal de status e ausente automático (#60)", () => {
  it("começa disponível, vira ausente depois de 5 min parado e volta ao mexer", () => {
    const signal = new StatusSignal(0);
    expect(signal.chosen).toBe("available");
    expect(signal.effective).toBe("available");
    expect(signal.tick(AWAY_AFTER_MS - 1)).toBeNull();
    expect(signal.effective).toBe("available");
    expect(signal.tick(AWAY_AFTER_MS)).toBe("away");
    expect(signal.effective).toBe("away");
    expect(signal.chosen).toBe("available");
    expect(signal.tick(AWAY_AFTER_MS + 60_000)).toBeNull();
    expect(signal.activity(AWAY_AFTER_MS + 61_000)).toBe("available");
    expect(signal.effective).toBe("available");
    expect(signal.activity(AWAY_AFTER_MS + 62_000)).toBeNull();
  });

  it("ocupado escolhido à mão continua ocupado mesmo depois de 10 min parado", () => {
    const signal = new StatusSignal(1_000);
    expect(signal.choose("busy", 2_000)).toBe("busy");
    expect(signal.chosen).toBe("busy");
    expect(signal.effective).toBe("busy");
    expect(signal.tick(2_000 + 10 * 60_000)).toBeNull();
    expect(signal.effective).toBe("busy");
  });

  it("em Ocupado, nem minimizar nem ficar parado vira Ausente; voltar minimizado para Disponível vira (#106)", () => {
    const signal = new StatusSignal(0);
    signal.choose("busy", 0);
    expect(signal.hidden(true, 1_000)).toBeNull();
    expect(signal.tick(60 * 60_000)).toBeNull();
    expect(signal.effective).toBe("busy");
    expect(signal.choose("available", 60 * 60_000)).toBe("away");
    expect(signal.hidden(false, 60 * 60_000 + 1_000)).toBe("available");
  });

  it("escolher disponível depois de 6 min parado conta como atividade e volta para disponível", () => {
    const signal = new StatusSignal(0);
    signal.choose("busy", 0);
    const sixMin = 6 * 60_000;
    expect(signal.choose("available", sixMin)).toBe("available");
    expect(signal.chosen).toBe("available");
    expect(signal.effective).toBe("available");
    expect(signal.tick(sixMin + AWAY_AFTER_MS - 1)).toBeNull();
    expect(signal.tick(sixMin + AWAY_AFTER_MS)).toBe("away");
  });

  it("app minimizado ou na bandeja: ausente na hora, e volta disponível ao reaparecer (sem esperar os 5 min)", () => {
    const signal = new StatusSignal(0);
    expect(signal.hidden(true, 1_000)).toBe("away");
    expect(signal.effective).toBe("away");
    expect(signal.tick(2_000)).toBeNull();
    expect(signal.hidden(false, 10 * 60_000)).toBe("available");
    expect(signal.tick(10 * 60_000 + 1_000)).toBeNull();
  });

  it("ocupado escolhido à mão continua ocupado com o app minimizado", () => {
    const signal = new StatusSignal(0);
    signal.choose("busy", 0);
    expect(signal.hidden(true, 1_000)).toBeNull();
    expect(signal.effective).toBe("busy");
    expect(signal.hidden(false, 2_000)).toBeNull();
  });

  it("ao reconectar (welcome novo), reenvia quando o servidor guarda um status diferente do seu", () => {
    const signal = new StatusSignal(0);
    const both = [FEATURE_TYPING, FEATURE_STATUS];
    expect(statusToResend(signal, both, undefined)).toBeNull();
    signal.choose("busy", 1_000);
    expect(statusToResend(signal, both, undefined)).toBe("busy");
    expect(statusToResend(signal, both, "busy")).toBeNull();
    expect(statusToResend(signal, [FEATURE_TYPING], undefined)).toBeNull();
  });

  it("com foco (#177) de um dos lados, reenvia mesmo com o status igual: o servidor pode ter outro horário, ou nenhum", () => {
    const signal = new StatusSignal(0);
    signal.choose("busy", 1_000);
    expect(statusToResend(signal, [FEATURE_STATUS], "busy", true)).toBe("busy");
    expect(statusToResend(signal, [FEATURE_TYPING], "busy", true)).toBeNull();
  });

  it("servidor que não percebeu a queda ainda guarda Ocupado: reenvia Disponível", () => {
    const signal = new StatusSignal(0);
    expect(statusToResend(signal, [FEATURE_STATUS], "busy")).toBe("available");
    expect(statusToResend(signal, [FEATURE_STATUS], "away")).toBe("available");
  });
});

describe("envio do status sem passar do limite do servidor (#60)", () => {
  it("manda na hora o primeiro e segura os rápidos demais, mandando só o último depois", () => {
    const sent: string[] = [];
    const sender = new StatusSender((status) => sent.push(status));
    expect(sender.push("busy", 0)).toBeNull();
    expect(sent).toEqual(["busy"]);
    expect(sender.push("away", 100)).toBe(STATUS_SEND_GAP_MS - 100);
    expect(sender.push("available", 200)).toBe(STATUS_SEND_GAP_MS - 200);
    expect(sent).toEqual(["busy"]);
    sender.flush(STATUS_SEND_GAP_MS);
    expect(sent).toEqual(["busy", "available"]);
    sender.flush(STATUS_SEND_GAP_MS + 10);
    expect(sent).toEqual(["busy", "available"]);
  });

  it("depois do intervalo, manda na hora de novo", () => {
    const sent: string[] = [];
    const sender = new StatusSender((status) => sent.push(status));
    sender.push("busy", 0);
    expect(sender.push("away", STATUS_SEND_GAP_MS)).toBeNull();
    expect(sent).toEqual(["busy", "away"]);
  });
});

describe("recado: reenvio e envio no limite (#77)", () => {
  const both = ["status", "statusNote"];
  it("ao reconectar, reenvia o seu recado quando o servidor guarda outro (ou nenhum)", () => {
    expect(noteToResend("almoço", both, undefined)).toEqual({ note: "almoço" });
    expect(noteToResend("almoço", both, "almoço")).toBeNull();
    expect(noteToResend(null, both, undefined)).toBeNull();
    // O servidor não percebeu a queda e ainda tem o antigo: apagar de novo.
    expect(noteToResend(null, both, "antigo")).toEqual({ note: null });
    expect(noteToResend("almoço", ["status"], undefined)).toBeNull();
  });

  it("três recados seguidos: sai o primeiro e, depois do intervalo, só o último", () => {
    const sent: (string | null)[] = [];
    const sender = new StatusSender<string | null>((note) => sent.push(note));
    expect(sender.push("um", 0)).toBeNull();
    expect(sender.push("dois", 100)).toBe(STATUS_SEND_GAP_MS - 100);
    expect(sender.push(null, 200)).toBe(STATUS_SEND_GAP_MS - 200);
    sender.flush(STATUS_SEND_GAP_MS);
    expect(sent).toEqual(["um", null]);
  });
});

describe("NoteKeeper: o recado que é seu (#77)", () => {
  const both = ["status", "statusNote"];
  it("no primeiro welcome adota o recado que o servidor ainda guarda, sem reenviar nem apagar", () => {
    const keeper = new NoteKeeper();
    expect(keeper.welcome(both, "antigo")).toBeNull();
    expect(keeper.note).toBe("antigo");
    // Depois de uma queda que o servidor percebeu (leave), o recado volta.
    expect(keeper.welcome(both, undefined)).toEqual({ note: "antigo" });
  });
  it("acompanha o eco do servidor e a escolha da pessoa", () => {
    const keeper = new NoteKeeper();
    keeper.welcome(both, undefined);
    keeper.choose("almoço");
    expect(keeper.welcome(both, undefined)).toEqual({ note: "almoço" });
    keeper.heard(null);
    expect(keeper.note).toBeNull();
    // O servidor não percebeu a queda e ainda tem o antigo: apagar de novo.
    keeper.choose(null);
    expect(keeper.welcome(both, "almoço")).toEqual({ note: null });
  });
});
