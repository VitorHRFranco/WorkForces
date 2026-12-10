import { describe, expect, it } from "vitest";
import { AWAY_ALPHA, nextStatus, statusAlpha, statusColor } from "../src/game/status-dot";

describe("bolinha e ciclo do status (#60)", () => {
  it("statusColor devolve a cor de cada status e null para undefined", () => {
    expect(statusColor(undefined)).toBeNull();
    expect(statusColor("available")).toBe(0x38d973);
    expect(statusColor("busy")).toBe(0xe5484d);
    expect(statusColor("away")).toBe(0xf4b41b);
  });

  it("nextStatus alterna available → busy → away → available", () => {
    expect(nextStatus("available")).toBe("busy");
    expect(nextStatus("busy")).toBe("away");
    expect(nextStatus("away")).toBe("available");
  });

  it("quem está ausente aparece meio transparente; os outros, normais", () => {
    expect(statusAlpha("away")).toBe(AWAY_ALPHA);
    expect(AWAY_ALPHA).toBeLessThan(1);
    expect(statusAlpha("busy")).toBe(1);
    expect(statusAlpha("available")).toBe(1);
    expect(statusAlpha(undefined)).toBe(1);
  });
});
