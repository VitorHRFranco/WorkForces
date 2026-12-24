/**
 * A página tem o microfone, para a conversa por voz (#89), e a captura de tela logo depois de a pessoa escolher o que
 * mostrar (#118, `captureArmed`), sempre pedidos pela própria página do app. Câmera, notificações e o resto são negados.
 * `setSinkId` (escolher a saída de som) pede `speaker-selection`.
 */
export function allowPermission(permission: string, mediaTypes: readonly string[] | undefined, fromPage: boolean, captureArmed = false): boolean {
  if (!fromPage) return false;
  if (permission === "speaker-selection") return true;
  if (permission === "display-capture") return captureArmed;
  if (permission !== "media" || mediaTypes === undefined) return false;
  // O Electron pede a captura de tela como mídia sem tipo nenhum.
  return mediaTypes.length === 0 ? captureArmed : mediaTypes.every((type) => type === "audio");
}
