import { describe, expect, it } from "vitest";
import { canOpenPause, nextTab, pauseAfterKey, type PauseGuard } from "../src/office/pause-state";

const ALL_CLOSED: PauseGuard = {
  ready: true,
  menu: false,
  modal: false,
  ownOpen: false,
  peopleOpen: false,
  chatOpen: false,
  claimDesk: false,
  adminConfirm: false,
  bannedOpen: false,
  endScreen: false,
  deskPanelOpen: false,
  choosing: false,
  pauseOpen: false,
  typingInField: false,
};

describe("estado do menu de pausa (#80)", () => {
  it("abre só quando nada mais está aberto e o foco não está num campo", () => {
    expect(canOpenPause(ALL_CLOSED)).toBe(true);
  });

  it("não abre com o foco num campo de texto", () => {
    expect(canOpenPause({ ...ALL_CLOSED, typingInField: true })).toBe(false);
  });

  it("não abre enquanto o escritório não carregou", () => {
    expect(canOpenPause({ ...ALL_CLOSED, ready: false })).toBe(false);
  });

  it("não abre quando qualquer menu, modal, painel ou tela do escritório está aberto", () => {
    const blockers: (keyof Omit<PauseGuard, "ready" | "typingInField">)[] = [
      "menu",
      "modal",
      "ownOpen",
      "peopleOpen",
      "chatOpen",
      "claimDesk",
      "adminConfirm",
      "bannedOpen",
      "endScreen",
      "deskPanelOpen",
      "choosing",
      "pauseOpen",
    ];
    for (const blocker of blockers) {
      expect(canOpenPause({ ...ALL_CLOSED, [blocker]: true }), blocker).toBe(false);
    }
  });

  it("Esc em settings volta para main; em main fecha; fechado só abre se canOpen for true", () => {
    expect(pauseAfterKey("settings", "Escape")).toBe("main");
    expect(pauseAfterKey("main", "Escape")).toBe(null);
    expect(pauseAfterKey(null, "Escape", true)).toBe("main");
    expect(pauseAfterKey(null, "Escape", false)).toBe(null);
  });

  it("nas abas das Configurações, as setas dão a volta e Home e End vão às pontas", () => {
    expect(nextTab("general", "ArrowRight")).toBe("graphics");
    expect(nextTab("sounds", "ArrowRight")).toBe("general");
    expect(nextTab("general", "ArrowLeft")).toBe("sounds");
    expect(nextTab("graphics", "Home")).toBe("general");
    expect(nextTab("graphics", "End")).toBe("sounds");
    expect(nextTab("graphics", "Enter")).toBeNull();
  });

  it("outras teclas não mudam o estado da pausa", () => {
    expect(pauseAfterKey(null, "Enter", true)).toBe(null);
    expect(pauseAfterKey("main", "Enter")).toBe("main");
    expect(pauseAfterKey("settings", "a")).toBe("settings");
  });
});
