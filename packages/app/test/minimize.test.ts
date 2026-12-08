import { describe, expect, it } from "vitest";
import { minimizeAndHold, type WindowApi } from "../src/win/minimize.js";

/** Uma janela de mentira: `restoreAt` são os instantes (ms) em que "alguém" a traz de volta à tela. */
function fakeWindow(
  options: { appearsAt?: number | null; restoreAt?: number[]; activeAfterMinimize?: boolean; activeAt?: number } = {},
) {
  let now = 0;
  const appearsAt = options.appearsAt === undefined ? 0 : options.appearsAt;
  const restores = [...(options.restoreAt ?? [])];
  let minimized = false;
  let minimizeCalls = 0;
  let appTookFocus = false;
  const tick = () => {
    while (restores.length > 0 && restores[0]! <= now) {
      restores.shift();
      minimized = false;
    }
  };
  const api: WindowApi = {
    find: () => (appearsAt !== null && now >= appearsAt ? "hwnd" : null),
    minimize: () => {
      minimizeCalls++;
      minimized = true;
    },
    restore: () => {
      minimized = false;
    },
    isMinimized: () => {
      tick();
      return minimized;
    },
    // O Windows pode deixar a janela minimizada ativa, com o foco do teclado nela (visto no app real, #54).
    // `activeAt`: o terminal se ativa sozinho nesse instante, já minimizado (visto no app real, #54). O app o tira da frente.
    isForeground: () =>
      (options.activeAfterMinimize ?? false) || (!appTookFocus && options.activeAt !== undefined && now >= options.activeAt),
  };
  const clock = {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
      tick();
    },
  };
  /** O app tomou o foco: a janela do agente deixa de ser a ativa. */
  const appTakesFocus = () => {
    appTookFocus = true;
  };
  return { api, clock, appTakesFocus, state: () => ({ minimized, minimizeCalls, now }) };
}

const OPTIONS = { findTimeoutMs: 5_000, watchMs: 3_000, pollMs: 200 };

describe("minimizar a janela do agente e mantê-la minimizada (#54)", () => {
  it("o Windows Terminal restaura a janela logo depois de abrir: o app minimiza de novo", async () => {
    // Medido no app instalado: minimizada em ~1,3 s, de volta à tela 300 ms depois.
    const w = fakeWindow({ appearsAt: 1_300, restoreAt: [1_600] });
    expect(await minimizeAndHold(w.api, "WorkForces · x", { ...OPTIONS, ...w.clock })).toBe(true);
    expect(w.state().minimized).toBe(true);
    expect(w.state().minimizeCalls).toBe(2);
  });

  it("a janela que fica minimizada é minimizada uma vez só", async () => {
    const w = fakeWindow();
    expect(await minimizeAndHold(w.api, "WorkForces · x", { ...OPTIONS, ...w.clock })).toBe(true);
    expect(w.state()).toMatchObject({ minimized: true, minimizeCalls: 1 });
  });

  it("minimiza de novo uma vez só: quem abre a janela de propósito depois fica com ela aberta", async () => {
    const w = fakeWindow({ restoreAt: [300, 1_500] });
    await minimizeAndHold(w.api, "WorkForces · x", { ...OPTIONS, ...w.clock });
    await w.clock.sleep(OPTIONS.watchMs);
    expect(w.state().minimizeCalls).toBe(2);
    expect(w.state().minimized).toBe(false);
  });

  it("a vigia acaba no prazo, mesmo sem a janela voltar", async () => {
    const w = fakeWindow();
    await minimizeAndHold(w.api, "WorkForces · x", { ...OPTIONS, ...w.clock });
    expect(w.state().now).toBeLessThanOrEqual(OPTIONS.watchMs + OPTIONS.pollMs);
  });

  it("sem a janela no prazo, não minimiza nada e devolve false", async () => {
    const w = fakeWindow({ appearsAt: null });
    expect(await minimizeAndHold(w.api, "WorkForces · x", { ...OPTIONS, ...w.clock })).toBe(false);
    expect(w.state().minimizeCalls).toBe(0);
  });

  it("a janela minimizada que ficou com o foco devolve o foco ao app", async () => {
    const w = fakeWindow({ activeAfterMinimize: true });
    let focused = 0;
    await minimizeAndHold(w.api, "WorkForces · x", { ...OPTIONS, ...w.clock, focusApp: () => focused++ });
    expect(focused).toBeGreaterThan(0);
  });

  it("o terminal que se ativa já minimizado, depois de o app minimizá-lo, devolve o foco ao app", async () => {
    // Medido no app real: o foco ainda estava no app ao minimizar; o Windows Terminal se ativou ~1 s depois.
    const w = fakeWindow({ activeAt: 1_000 });
    let focused = 0;
    const focusApp = () => {
      focused++;
      w.appTakesFocus();
    };
    await minimizeAndHold(w.api, "WorkForces · x", { ...OPTIONS, ...w.clock, focusApp });
    expect(focused).toBe(1);
    expect(w.state().minimizeCalls).toBe(1);
  });

  it("se o Windows recusar o foco, o app tenta duas vezes e para: a janela dele não fica piscando", async () => {
    const w = fakeWindow({ activeAfterMinimize: true });
    let focused = 0;
    await minimizeAndHold(w.api, "WorkForces · x", { ...OPTIONS, ...w.clock, focusApp: () => focused++ });
    expect(focused).toBe(2);
  });

  it("sem o foco na janela do agente (a pessoa já foi para outro programa), o app não toma o foco", async () => {
    const w = fakeWindow({ activeAfterMinimize: false, restoreAt: [300] });
    let focused = 0;
    await minimizeAndHold(w.api, "WorkForces · x", { ...OPTIONS, ...w.clock, focusApp: () => focused++ });
    expect(focused).toBe(0);
  });

  it("título vazio casaria com qualquer janela: devolve false sem procurar", async () => {
    const w = fakeWindow();
    expect(await minimizeAndHold(w.api, "", { ...OPTIONS, ...w.clock })).toBe(false);
    expect(w.state().minimizeCalls).toBe(0);
  });
});
