let flash: string | null = null;

/** Guarda um aviso para a próxima tela inicial. */
export function setFlash(text: string): void {
  flash = text;
}

/** Entrega o aviso guardado, uma vez só. */
export function takeFlash(): string | null {
  const text = flash;
  flash = null;
  return text;
}

let nextView: "meu" | null = null;

/** A próxima tela inicial abre direto em Meu escritório (quem volta do Configurar). */
export function setNextView(view: "meu"): void {
  nextView = view;
}

/** Entrega a vista guardada, uma vez só. */
export function takeNextView(): "meu" | null {
  const view = nextView;
  nextView = null;
  return view;
}
