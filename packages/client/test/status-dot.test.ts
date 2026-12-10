import { describe, expect, it } from "vitest";
import { nextStatus, statusColor } from "../src/game/status-dot";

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
});
