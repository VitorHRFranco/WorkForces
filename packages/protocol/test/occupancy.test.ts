import { describe, expect, it } from "vitest";
import { Occupancy, officeFull } from "../src/index.js";

describe("lotação do escritório (#70)", () => {
  it("aceita números inteiros coerentes e recusa o resto (vem de fora, pelo /api/health)", () => {
    expect(Occupancy.safeParse({ online: 2, desksTaken: 6, desksTotal: 8 }).success).toBe(true);
    expect(Occupancy.safeParse({ online: -1, desksTaken: 6, desksTotal: 8 }).success).toBe(false);
    expect(Occupancy.safeParse({ online: 2, desksTaken: 9, desksTotal: 8 }).success).toBe(false);
    expect(Occupancy.safeParse({ online: 2.5, desksTaken: 6, desksTotal: 8 }).success).toBe(false);
    expect(Occupancy.safeParse({ online: "2", desksTaken: 6, desksTotal: 8 }).success).toBe(false);
    expect(Occupancy.safeParse(undefined).success).toBe(false);
  });

  it("cheio é sem mesa livre; escritório sem mesas nunca está cheio", () => {
    expect(officeFull({ online: 0, desksTaken: 8, desksTotal: 8 })).toBe(true);
    expect(officeFull({ online: 8, desksTaken: 7, desksTotal: 8 })).toBe(false);
    expect(officeFull({ online: 0, desksTaken: 0, desksTotal: 0 })).toBe(false);
  });
});
