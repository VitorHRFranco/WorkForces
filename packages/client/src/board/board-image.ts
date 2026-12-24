import { BOARD_SIZE, NOTE_SIZE, type BoardNote, type BoardStroke } from "@workforces/protocol";
import { NOTE_HEX, drawStroke } from "./strokes";

/** Escala do PNG exportado: 3200×1800 (2× o quadro lógico 1600×900, #119). */
export const EXPORT_SCALE = 2;
export const EXPORT_WIDTH = BOARD_SIZE.width * EXPORT_SCALE;
export const EXPORT_HEIGHT = BOARD_SIZE.height * EXPORT_SCALE;

const BOARD_BG = "#fbfaf5";
const INK = "#1f2324";
/** Margens do texto dentro do post-it, em unidades do quadro. */
const TEXT_PAD = { x: 16, top: 18, bottom: 22 };
const TEXT_WIDTH = NOTE_SIZE - TEXT_PAD.x * 2;
const TEXT_HEIGHT = NOTE_SIZE - TEXT_PAD.top - TEXT_PAD.bottom;
const TEXT_SIZES = [28, 26, 24, 22, 20, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8];
const FONT_FAMILY = '"Patrick Hand", system-ui, "Segoe UI", sans-serif';

/** Quebra o texto do post-it em linhas que cabem em `maxWidth`, quebrando palavras longas quando preciso. */
export function wrapNoteLines(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const paragraphs = text.split("\n");
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (para === "") {
      lines.push("");
      continue;
    }
    const words = para.split(" ");
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current);
        current = "";
      }
      if (measure(word) <= maxWidth) {
        current = word;
        continue;
      }
      // Palavra longa demais para uma linha: quebra letra a letra (por code points).
      let chunk = "";
      for (const ch of Array.from(word)) {
        if (chunk && measure(chunk + ch) > maxWidth) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    }
    if (current || para.endsWith(" ")) lines.push(current);
  }
  return lines;
}

/** Escolhe o maior tamanho de fonte que faz todo o texto caber dentro da caixa do post-it. */
export function fitNoteText(
  text: string,
  boxWidth: number,
  boxHeight: number,
  measureAt: (fontSize: number, sample: string) => number,
  sizes: readonly number[] = TEXT_SIZES,
): { fontSize: number; lineHeight: number; lines: string[] } {
  for (const fontSize of sizes) {
    const lineHeight = Math.round(fontSize * 1.15);
    const lines = wrapNoteLines(text, boxWidth, (s) => measureAt(fontSize, s));
    if (lines.length * lineHeight <= boxHeight) {
      return { fontSize, lineHeight, lines };
    }
  }
  const fontSize = sizes[sizes.length - 1]!;
  const lineHeight = Math.round(fontSize * 1.15);
  const lines = wrapNoteLines(text, boxWidth, (s) => measureAt(fontSize, s));
  return { fontSize, lineHeight, lines };
}

let measuring: CanvasRenderingContext2D | null = null;

/** Tamanho da letra e linhas do texto, em unidades do quadro: a tela e o PNG usam a mesma conta, e nada fica cortado. */
export function layoutNoteText(text: string): { fontSize: number; lineHeight: number; lines: string[] } {
  measuring ??= document.createElement("canvas").getContext("2d");
  const ctx = measuring;
  if (!ctx) throw new Error("canvas 2d indisponível");
  return fitNoteText(text, TEXT_WIDTH, TEXT_HEIGHT, (fontSize, sample) => {
    ctx.font = `${fontSize}px ${FONT_FAMILY}`;
    return ctx.measureText(sample).width;
  });
}

/** Carrega a letra dos post-its; medir antes disso daria as quebras de outra letra. */
export async function loadNoteFont(): Promise<void> {
  await document.fonts.load(`20px ${FONT_FAMILY}`).catch(() => {});
}

function drawNote(ctx: CanvasRenderingContext2D, note: BoardNote, scale: number): void {
  const x = note.x * scale;
  const y = note.y * scale;
  const size = NOTE_SIZE * scale;
  const fold = 20 * scale;
  const color = NOTE_HEX[note.color];

  ctx.save();
  // Sombra suave do papel.
  ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
  ctx.shadowBlur = 10 * scale;
  ctx.shadowOffsetX = 3 * scale;
  ctx.shadowOffsetY = 6 * scale;

  // Corpo recortado no cantinho inferior direito (como `postit.css`).
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + size, y);
  ctx.lineTo(x + size, y + size - fold);
  ctx.lineTo(x + size - fold, y + size);
  ctx.lineTo(x, y + size);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();

  // Desliga sombra para faixa de cola, dobra e texto.
  ctx.shadowColor = "transparent";

  // Faixa de cola no topo.
  ctx.fillStyle = "rgba(0, 0, 0, 0.05)";
  ctx.fillRect(x, y, size, 12 * scale);

  // Cantinho dobrado.
  ctx.beginPath();
  ctx.moveTo(x + size - fold, y + size - fold);
  ctx.lineTo(x + size, y + size - fold);
  ctx.lineTo(x + size - fold, y + size);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
  ctx.fill();

  // Texto do post-it, sempre texto puro e contido dentro do papel.
  if (note.text.length > 0) {
    const padX = TEXT_PAD.x * scale;
    const padTop = TEXT_PAD.top * scale;
    const fitted = layoutNoteText(note.text);
    ctx.font = `${fitted.fontSize * scale}px ${FONT_FAMILY}`;
    ctx.fillStyle = INK;
    ctx.textBaseline = "top";
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y + padTop, size, TEXT_HEIGHT * scale);
    ctx.clip();
    for (let i = 0; i < fitted.lines.length; i++) {
      ctx.fillText(fitted.lines[i]!, x + padX, y + padTop + i * fitted.lineHeight * scale);
    }
    ctx.restore();
  }

  ctx.restore();
}

/** Renderiza o quadro inteiro num PNG de 3200×1800 com fundo, traços e post-its na fonte do app (#119). */
export async function boardImage(notes: readonly BoardNote[], strokes: readonly BoardStroke[]): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = EXPORT_WIDTH;
  canvas.height = EXPORT_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d indisponível");

  await loadNoteFont();

  ctx.fillStyle = BOARD_BG;
  ctx.fillRect(0, 0, EXPORT_WIDTH, EXPORT_HEIGHT);
  // Os traços num canvas só deles: a borracha não pode furar o fundo.
  const ink = document.createElement("canvas");
  ink.width = EXPORT_WIDTH;
  ink.height = EXPORT_HEIGHT;
  const inkCtx = ink.getContext("2d");
  if (!inkCtx) throw new Error("canvas 2d indisponível");
  for (const stroke of strokes) drawStroke(inkCtx, stroke, EXPORT_SCALE);
  ctx.drawImage(ink, 0, 0);
  for (const note of notes) drawNote(ctx, note, EXPORT_SCALE);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("falha ao gerar imagem PNG");
  return new Uint8Array(await blob.arrayBuffer());
}
