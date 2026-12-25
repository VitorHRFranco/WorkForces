import { SCREEN } from "@workforces/protocol";

const MAX_WIDTH = 128;
const MAX_HEIGHT = 72;

/** A miniatura do primeiro quadro (#118), para quem ainda não assiste: a imagem sai daqui já pequena demais para se ler um texto de tamanho normal. */
export function previewOf(frame: VideoFrame): string | null {
  const scale = Math.min(1, MAX_WIDTH / frame.displayWidth, MAX_HEIGHT / frame.displayHeight);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(frame.displayWidth * scale));
  canvas.height = Math.max(1, Math.round(frame.displayHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  context.drawImage(frame, 0, 0, canvas.width, canvas.height);
  const image = canvas.toDataURL("image/jpeg", 0.7);
  return image.length <= SCREEN.previewMaxChars ? image : null;
}
