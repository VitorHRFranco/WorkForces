/** Estado do menu de pausa no escritório (#80): fechado, menu principal ou configurações. */
export type PauseView = null | "main" | "settings";

/** As abas das Configurações, na ordem em que aparecem. */
export const SETTINGS_TABS = ["general", "graphics", "sounds"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** A aba depois de uma tecla na lista de abas: as setas dão a volta, Home e End vão às pontas; null = a tecla não é das abas. */
export function nextTab(current: SettingsTab, key: string): SettingsTab | null {
  const last = SETTINGS_TABS.length - 1;
  const at = SETTINGS_TABS.indexOf(current);
  if (key === "ArrowRight") return SETTINGS_TABS[at === last ? 0 : at + 1]!;
  if (key === "ArrowLeft") return SETTINGS_TABS[at === 0 ? last : at - 1]!;
  if (key === "Home") return SETTINGS_TABS[0];
  return key === "End" ? SETTINGS_TABS[last]! : null;
}

/** Tudo que impede o Esc de abrir o menu de pausa no escritório (#80). */
export interface PauseGuard {
  /** O escritório terminou de carregar e está ativo (false enquanto carrega ou na tela de erro). */
  ready?: boolean;
  /** Algum menu da pilha do canto está aberto (`agent` ou `office`). */
  menu: boolean;
  /** Algum modal do escritório está aberto (`computers`, `customize`, `note`). */
  modal: boolean;
  /** O painel "Meus agentes" tem o foco (o terminal do agente fica com o Esc). */
  ownOpen: boolean;
  /** A lista "Quem está aqui" está aberta. */
  peopleOpen: boolean;
  /** O foco está no chat. */
  chatOpen: boolean;
  /** A confirmação de ficar com uma mesa livre está aberta. */
  claimDesk: boolean;
  /** A confirmação de expulsar/banir (admin) está aberta. */
  adminConfirm: boolean;
  /** A lista de contas banidas (admin) está aberta. */
  bannedOpen: boolean;
  /** A tela final do escritório (cheio, expulso, banido) está na tela. */
  endScreen: boolean;
  /** O painel de agentes da mesa visitada tem o foco. */
  deskPanelOpen: boolean;
  /** A pessoa está escolhendo a mesa ao entrar pela primeira vez (#68). */
  choosing: boolean;
  /** O próprio menu de pausa já está aberto. */
  pauseOpen?: boolean;
  /** O foco (ou o alvo do evento) está num campo de texto. */
  typingInField: boolean;
}

/** O Esc só abre o menu de pausa quando nada mais está aberto e o foco não está num campo de texto. */
export function canOpenPause(state: PauseGuard): boolean {
  if (state.ready === false) return false;
  return !(
    state.menu ||
    state.modal ||
    state.ownOpen ||
    state.peopleOpen ||
    state.chatOpen ||
    state.claimDesk ||
    state.adminConfirm ||
    state.bannedOpen ||
    state.endScreen ||
    state.deskPanelOpen ||
    state.choosing ||
    state.pauseOpen ||
    state.typingInField
  );
}

/**
 * O estado da pausa depois de uma tecla:
 * - outra tecla não muda nada;
 * - em "settings", Esc volta para "main";
 * - em "main", Esc fecha (null);
 * - fechada (null), Esc abre em "main" só quando `canOpen` é true.
 */
export function pauseAfterKey(current: PauseView, key: string, canOpen = false): PauseView {
  if (key !== "Escape") return current;
  if (current === "settings") return "main";
  if (current === "main") return null;
  return canOpen ? "main" : null;
}
