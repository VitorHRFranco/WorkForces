import type { OfficeSummary } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { launcherMenu } from "../src/pages/launcher/launcher-menu";

const office = (id: string, extra: Partial<OfficeSummary> = {}): OfficeSummary => ({
  id,
  url: `https://${id}.exemplo`,
  host: `${id}.exemplo`,
  userName: "ana",
  loggedIn: true,
  hosted: false,
  pinned: false,
  lastUsed: false,
  ...extra,
});

describe("o menu da tela inicial", () => {
  it("sem nenhum escritório, é o da primeira vez", () => {
    expect(launcherMenu([])).toEqual({ mode: "primeira", continueId: null, savedCount: 0 });
  });

  it("com o escritório deste computador configurado, mesmo sem entrada salva, é o normal (para achar o Ligar e entrar)", () => {
    expect(launcherMenu([], { hasHost: true }).mode).toBe("normal");
  });

  it("o Continuar abre o último usado; sem último, o primeiro de fora", () => {
    expect(launcherMenu([office("a"), office("b", { lastUsed: true })])).toEqual({ mode: "normal", continueId: "b", savedCount: 2 });
    expect(launcherMenu([office("a"), office("b")]).continueId).toBe("a");
  });

  it("o Continuar nunca aponta para o escritório deste computador", () => {
    expect(launcherMenu([office("h", { hosted: true, lastUsed: true }), office("a")])).toEqual({ mode: "normal", continueId: "a", savedCount: 1 });
    expect(launcherMenu([office("h", { hosted: true })])).toEqual({ mode: "normal", continueId: null, savedCount: 0 });
  });
});
