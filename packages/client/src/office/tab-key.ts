/** Onde a pessoa está quando aperta o Tab (#117). */
export interface TabContext {
  /** O escritório está na tela, sem a tela final por cima. */
  ready: boolean;
  /** Escolhendo a mesa ao entrar (#68): a lista fica desligada. */
  choosing: boolean;
  /** Há um modal na frente: o Tab é dele. */
  modal: boolean;
  /** O alvo ou o foco é um campo ou um terminal: o Tab é dele. */
  typing: boolean;
}

/** "toggle" abre ou fecha a lista de quem está online; "block" só impede o Tab de mover o foco; "pass" não mexe na tecla. */
export type TabAction = "toggle" | "block" | "pass";

type TabEvent = Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "altKey" | "metaKey" | "repeat">;

/** O que o Tab faz no escritório: mostra quem está online, em vez de passar entre os botões. null = não é o Tab. */
export function tabAction(event: TabEvent, context: TabContext): TabAction | null {
  if (event.key !== "Tab") return null;
  if (!context.ready || context.modal || context.typing || event.ctrlKey || event.altKey || event.metaKey) return "pass";
  return context.choosing || event.shiftKey || event.repeat ? "block" : "toggle";
}
