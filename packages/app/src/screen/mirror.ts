/** O que está no ar: um monitor inteiro (`display`: qual, se o sistema diz) ou só uma janela. */
export interface Shown {
  whole: boolean;
  display: string | null;
}

/** O app está no monitor mostrado inteiro (#118): a cópia da própria tela, dentro dele, viraria um espelho infinito. Sem saber qual é o monitor, é melhor avisar. */
export function isMirror(shown: Shown | null, appDisplay: string): boolean {
  return shown !== null && shown.whole && (shown.display === null || shown.display === appDisplay);
}
