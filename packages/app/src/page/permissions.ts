/**
 * A página tem o microfone, para a conversa por voz (#89), e a captura de tela logo depois de a pessoa escolher o que
 * mostrar (#118, `mayCapture`), sempre pedidos pela própria página do app. Câmera, notificações e o resto são negados.
 * `setSinkId` (escolher a saída de som) pede `speaker-selection`; assistir a uma tela em tela cheia, `fullscreen`; copiar o
 * texto selecionado no terminal, `clipboard-sanitized-write` (#170). Ler a área de transferência continua negado.
 */
export function allowPermission(permission: string, mediaTypes: readonly string[] | undefined, fromPage: boolean, mayCapture: () => boolean = () => false): boolean {
  if (!fromPage) return false;
  if (permission === "speaker-selection" || permission === "fullscreen" || permission === "clipboard-sanitized-write") return true;
  if (permission === "display-capture") return mayCapture();
  if (permission !== "media" || mediaTypes === undefined) return false;
  // O Electron pede a captura de tela como mídia sem tipo nenhum.
  return mediaTypes.length === 0 ? mayCapture() : mediaTypes.every((type) => type === "audio");
}
