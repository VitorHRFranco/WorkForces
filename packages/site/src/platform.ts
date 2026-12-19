export type Platform = "windows" | "linux" | "other";

/** O sistema de quem visita, para o botão principal. Celular, tablet e Mac são "other": o app não existe para eles. */
export function detectPlatform(userAgent: string): Platform {
  if (/Android|iPhone|iPad|CrOS/.test(userAgent)) return "other";
  if (/Windows NT/.test(userAgent)) return "windows";
  if (/Linux/.test(userAgent)) return "linux";
  return "other";
}
