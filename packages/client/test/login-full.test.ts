import { describe, expect, it } from "vitest";
import { fullGate } from "../src/pages/login-full";

const FULL = { online: 1, desksTaken: 8, desksTotal: 8 };

describe("fullGate (#70)", () => {
  it("cheio só para quem não tem conta lembrada ali, fora do escritório deste computador", () => {
    expect(fullGate({ hosted: false, userName: null }, FULL)).toBe("full");
    expect(fullGate({ hosted: false, userName: "ana" }, FULL)).toBe("open");
    // Mesmo endereço e certificado já salvos com conta, entrando de novo por IP e porta.
    expect(fullGate({ hosted: false, userName: null, knownAccount: true }, FULL)).toBe("open");
    expect(fullGate({ hosted: true, userName: null }, FULL)).toBe("open");
    expect(fullGate({ hosted: false, userName: null }, { online: 0, desksTaken: 7, desksTotal: 8 })).toBe("open");
  });

  it("lotação ausente ou incoerente (escritório antigo, texto de fora) não bloqueia", () => {
    expect(fullGate({ hosted: false, userName: null }, undefined)).toBe("open");
    expect(fullGate({ hosted: false, userName: null }, { online: 0, desksTaken: 9, desksTotal: 8 })).toBe("open");
    expect(fullGate({ hosted: false, userName: null }, "cheio")).toBe("open");
  });
});
