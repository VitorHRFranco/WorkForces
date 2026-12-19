/**
 * A única permissão que a página tem é o microfone, para a conversa por voz (#89), e só pedida pela própria página do app.
 * Câmera, tela, notificações e todo o resto continuam negados. `setSinkId` (escolher a saída de som) pede `speaker-selection`.
 */
export function allowPermission(permission: string, mediaTypes: readonly string[] | undefined, fromPage: boolean): boolean {
  if (!fromPage) return false;
  if (permission === "speaker-selection") return true;
  return permission === "media" && mediaTypes !== undefined && mediaTypes.length > 0 && mediaTypes.every((type) => type === "audio");
}
