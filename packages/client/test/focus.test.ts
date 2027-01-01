import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../src/i18n";
import { FocusDesk, focusClock, focusLeft, focusOver, focusTag, focusUntil, unreachableText } from "../src/office/focus";

const MIN = 60_000;
beforeEach(() => setLang("pt-BR"));
afterEach(() => setLang("pt-BR"));

describe("o tempo do foco (#177)", () => {
  it("conta a partir de agora, e sem limite nunca acaba", () => {
    expect(focusUntil(25, 1_000)).toEqual({ until: 1_000 + 25 * MIN });
    expect(focusUntil(null, 1_000)).toEqual({ until: null });
    expect(focusOver({ until: 5_000 }, 4_999)).toBe(false);
    expect(focusOver({ until: 5_000 }, 5_000)).toBe(true);
    expect(focusOver({ until: null }, Number.MAX_SAFE_INTEGER)).toBe(false);
    expect(focusOver(null, 5_000)).toBe(false);
  });

  it("diz quanto falta, arredondado para cima", () => {
    expect(focusLeft({ until: 18 * MIN }, 0)).toBe("faltam 18 min");
    expect(focusLeft({ until: 18 * MIN }, 1)).toBe("faltam 18 min");
    expect(focusLeft({ until: 18 * MIN }, MIN)).toBe("faltam 17 min");
    expect(focusLeft({ until: 18 * MIN }, 17 * MIN)).toBe("falta 1 min");
    expect(focusLeft({ until: 18 * MIN }, 19 * MIN)).toBe("falta 1 min");
    expect(focusLeft({ until: null }, 0)).toBe("sem limite");
  });

  it("a plaquinha diz até quando, no jeito de cada idioma", () => {
    const at = new Date(2027, 0, 1, 15, 5).getTime();
    expect(focusClock(at)).toBe("15h05");
    expect(focusTag({ until: at })).toBe("em foco até 15h05");
    expect(focusTag({ until: null })).toBe("em foco");
    setLang("en");
    expect(focusTag({ until: at })).toMatch(/^focusing until 0?3:05\sPM$/);
  });
});

describe("quem chama alguém em foco (#177)", () => {
  it("lê até quando; sem limite, só que está em foco; e num Ocupado comum, o texto de sempre", () => {
    const until = new Date(2027, 0, 1, 15, 10).getTime();
    expect(unreachableText("meeting", "bia", { until })).toBe("bia está em foco até 15h10 e vai ver o convite depois.");
    expect(unreachableText("nudge", "bia", { until })).toBe("bia está em foco até 15h10.");
    expect(unreachableText("nudge", "bia", { until: null })).toBe("bia está em foco.");
    expect(unreachableText("nudge", "bia", undefined)).toBe("bia está no modo ocupado.");
  });
});

describe("a mesa durante o foco (#177)", () => {
  function desk(stored = false) {
    const sent: boolean[] = [];
    const link = { up: true };
    const note = { on: stored, get: () => note.on, set: (on: boolean) => void (note.on = on) };
    const focusDesk = new FocusDesk((closed) => {
      if (link.up) sent.push(closed);
      return link.up;
    });
    focusDesk.load(note);
    return { focusDesk, sent, link, note };
  }

  it("fecha a mesa aberta e abre no fim", () => {
    const { focusDesk, sent, note } = desk();
    focusDesk.start({ closed: false });
    expect([sent, note.on]).toEqual([[true], true]);
    focusDesk.end();
    expect([sent, note.on]).toEqual([[true, false], false]);
    focusDesk.end();
    expect(sent).toEqual([true, false]);
  });

  it("já fechada, ou sem mesa, não mexe em nada", () => {
    for (const mine of [{ closed: true }, undefined]) {
      const { focusDesk, sent } = desk();
      focusDesk.start(mine);
      focusDesk.end();
      expect(sent).toEqual([]);
    }
  });

  it("trocar o tempo no meio não esquece que a mesa estava aberta", () => {
    const { focusDesk, sent } = desk();
    focusDesk.start({ closed: false });
    focusDesk.start({ closed: true });
    focusDesk.end();
    expect(sent).toEqual([true, false]);
  });

  it("a pessoa mexeu na mesa durante o foco: vale a escolha dela", () => {
    const { focusDesk, sent, note } = desk();
    focusDesk.start({ closed: false });
    focusDesk.touched();
    focusDesk.end();
    expect([sent, note.on]).toEqual([[true], false]);
  });

  it("o app fechou em foco: a mesa volta na próxima entrada, uma vez só", () => {
    const { focusDesk, sent, note } = desk(true);
    focusDesk.welcome(false);
    focusDesk.welcome(false);
    expect([sent, note.on]).toEqual([[false], false]);
  });

  it("a conexão caiu: ainda em foco, a mesa segue fechada; se o foco acabou nesse meio tempo, abre ao voltar", () => {
    const { focusDesk, sent, link } = desk();
    focusDesk.start({ closed: false });
    focusDesk.welcome(true);
    expect(sent).toEqual([true, true]);
    link.up = false;
    focusDesk.end();
    link.up = true;
    focusDesk.welcome(false);
    expect(sent).toEqual([true, true, false]);
  });

  it("sem onde anotar, vale enquanto o app está aberto", () => {
    const sent: boolean[] = [];
    const focusDesk = new FocusDesk((closed) => sent.push(closed) > 0);
    focusDesk.start({ closed: false });
    focusDesk.end();
    expect(sent).toEqual([true, false]);
  });
});
