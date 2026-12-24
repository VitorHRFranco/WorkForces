/** Limite máximo de tamanho de uma imagem PNG enviada pelo quadro branco (10 MB, #119). */
export const BOARD_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

/** Assinatura padrão de 8 bytes de qualquer arquivo PNG. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

/** Confere tipo (`Uint8Array`), tamanho (até 10 MB) e assinatura PNG antes de abrir a janela de salvar (#119). */
export function validateBoardPng(value: unknown): Uint8Array | null {
  if (!(value instanceof Uint8Array)) return null;
  if (value.byteLength < PNG_SIGNATURE.length || value.byteLength > BOARD_IMAGE_MAX_BYTES) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (value[i] !== PNG_SIGNATURE[i]) return null;
  }
  return value;
}

/** Nome sugerido para salvar a imagem do quadro, com data e hora local (`quadro-AAAA-MM-DD-HHMM.png`). */
export function boardImageFilename(prefix: string, now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `${prefix}-${stamp}.png`;
}
