import { z } from "zod";

/** O servidor entende o quadro branco nas salas (#119): um servidor antigo derruba quem manda as mensagens dele. */
export const FEATURE_BOARD = "board";
/** Dimensões lógicas do quadro branco, em unidades do quadro (#119). */
export const BOARD_SIZE = { width: 1600, height: 900 } as const;
/** Tamanho de um post-it quadrado, em unidades do quadro (#119). */
export const NOTE_SIZE = 200;
/** Cores disponíveis para post-its (#119). */
export const NOTE_COLORS = ["amarelo", "rosa", "azul", "verde", "laranja", "roxo"] as const;
/** Cores disponíveis para a caneta (#119). */
export const PEN_COLORS = ["preto", "vermelho", "azul", "verde"] as const;
/** A borracha é um traço que apaga o que está por baixo, só por onde passa (#119). */
export const ERASER = "borracha";
/** Tamanhos da caneta e da borracha, do mais fino ao mais grosso (#119). */
export const STROKE_SIZES = [1, 2, 3, 4] as const;
/**
 * Limites por quadro (#119): 100 post-its de até 200 letras e 500 traços de caneta com até 30 mil pontos.
 * A borracha usa também a folga até o total, para dar para apagar com o quadro cheio.
 */
export const NOTES_MAX = 100;
export const NOTE_TEXT_MAX = 200;
export const INK_STROKES_MAX = 500;
export const STROKES_MAX = 700;
export const STROKE_POINTS_MAX = 400;
export const INK_POINTS_MAX = 30_000;
export const BOARD_POINTS_MAX = 36_000;
/** Quanto tempo sem mexer até o servidor soltar um post-it preso (#119). */
export const HOLD_IDLE_MS = 60_000;

/** Caracteres de controle proibidos no post-it (C0 exceto \n, DEL, C1, quebras Unicode e controles bidi). */
const BOARD_FORBIDDEN = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const LONE_SURROGATE = /\p{Cs}/u;

const room = z.string().min(1).max(40);
const personId = z.number().int().min(1);
const boardId = z.number().int().min(1);
const itemId = z.number().int().min(1);
const rev = z.number().int().min(1);
const ref = z.number().int().min(1);

export const NoteColor = z.enum(NOTE_COLORS);
export type NoteColor = z.infer<typeof NoteColor>;

export const PenColor = z.enum(PEN_COLORS);
export type PenColor = z.infer<typeof PenColor>;

export const StrokeColor = z.enum([...PEN_COLORS, ERASER]);
export type StrokeColor = z.infer<typeof StrokeColor>;

export const StrokeSize = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
export type StrokeSize = z.infer<typeof StrokeSize>;

/** Texto do post-it (#119): pode ficar vazio, aceita quebra de linha `\n`, recusa outros controles e limita por letras. */
export const BoardNoteText = z
  .string()
  .max(NOTE_TEXT_MAX * 2)
  .refine((text) => Array.from(text).length <= NOTE_TEXT_MAX, "até 200 caracteres")
  .refine((text) => !BOARD_FORBIDDEN.test(text) && !LONE_SURROGATE.test(text), "sem caracteres de controle");

const validStrokePoints = (points: number[]): boolean => {
  if (points.length % 2 !== 0) return false;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (x < 0 || x > BOARD_SIZE.width || y < 0 || y > BOARD_SIZE.height) return false;
  }
  return true;
};

/** Lista de pontos inteiros `[x0, y0, x1, y1, ...]` em número par, todos dentro da área do quadro (#119). */
export const BoardPoints = z
  .array(z.number().int())
  .max(STROKE_POINTS_MAX * 2)
  .refine(validStrokePoints, "pontos inteiros em número par dentro do quadro");

const NonEmptyBoardPoints = BoardPoints.refine((points) => points.length >= 2, "precisa de pelo menos um ponto");

/** Quem está segurando o post-it agora (#119). */
export const BoardHolder = z.object({ id: personId, name: z.string() });
export type BoardHolder = z.infer<typeof BoardHolder>;

/** Um post-it no quadro (#119). */
export const BoardNote = z.object({
  id: itemId,
  rev,
  x: z.number().int().min(0).max(BOARD_SIZE.width - NOTE_SIZE),
  y: z.number().int().min(0).max(BOARD_SIZE.height - NOTE_SIZE),
  color: NoteColor,
  text: BoardNoteText,
  heldBy: BoardHolder.nullable(),
});
export type BoardNote = z.infer<typeof BoardNote>;

/** Um traço de caneta ou borracha (#119): `[x0, y0, x1, y1, ...]`, inteiros. O `id` dá a ordem: o maior fica por cima. */
export const BoardStroke = z.object({
  id: itemId,
  color: StrokeColor,
  size: StrokeSize,
  points: NonEmptyBoardPoints,
});
export type BoardStroke = z.infer<typeof BoardStroke>;

/** Resultado de uma ação do quadro que leva `ref` (#119). */
export const BoardOutcome = z.enum(["ok", "held", "changed", "full"]);
export type BoardOutcome = z.infer<typeof BoardOutcome>;

/** App → servidor (#119). Só vai a um servidor que anunciou `FEATURE_BOARD`. */
export const BoardOpen = z.object({ type: z.literal("boardOpen"), room });
export const BoardClose = z.object({ type: z.literal("boardClose") });
export const BoardNoteAdd = z.object({
  type: z.literal("boardNoteAdd"),
  board: boardId,
  ref,
  x: z.number(),
  y: z.number(),
  color: NoteColor,
  text: BoardNoteText,
});
export const BoardNoteHold = z.object({ type: z.literal("boardNoteHold"), board: boardId, id: itemId });
export const BoardNoteDrop = z.object({ type: z.literal("boardNoteDrop"), board: boardId, id: itemId });
export const BoardNoteSet = z.object({
  type: z.literal("boardNoteSet"),
  board: boardId,
  ref,
  id: itemId,
  rev: rev.optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  color: NoteColor.optional(),
  text: BoardNoteText.optional(),
});
export const BoardNoteRemove = z.object({
  type: z.literal("boardNoteRemove"),
  board: boardId,
  ref,
  id: itemId,
  rev: rev.optional(),
});
export const BoardStrokeSend = z
  .object({
    type: z.literal("boardStroke"),
    board: boardId,
    ref,
    color: StrokeColor,
    size: StrokeSize,
    points: BoardPoints,
    done: z.boolean(),
  })
  .refine((message) => message.done || message.points.length >= 2, "pedaço sem pontos precisa encerrar o traço");
export const BoardErase = z.object({ type: z.literal("boardErase"), board: boardId, ref, id: itemId });
/** `note`: a cor do post-it que a pessoa segura no ponteiro, ainda sem colocar. */
const cursorPoint = z.object({
  x: z.number().int().min(0).max(BOARD_SIZE.width),
  y: z.number().int().min(0).max(BOARD_SIZE.height),
  note: z.enum(NOTE_COLORS).optional(),
});
export type BoardCursorPoint = z.infer<typeof cursorPoint>;
/** Onde está o ponteiro no quadro; null ao tirá-lo de lá. Não fica guardado. */
export const BoardCursorMove = z.object({ type: z.literal("boardCursorMove"), board: boardId, at: cursorPoint.nullable() });
export const BoardClear = z.object({ type: z.literal("boardClear"), board: boardId });

/** Servidor → app (#119); um app antigo nunca abre o quadro, então nunca recebe estas mensagens. */
export const BoardSnapshot = z.object({
  type: z.literal("board"),
  room,
  board: boardId,
  secret: z.boolean(),
  canClear: z.boolean(),
  notes: z.array(BoardNote).max(NOTES_MAX),
  strokes: z.array(BoardStroke).max(STROKES_MAX),
  /** Só no envio que segue uma limpeza: quem limpou. */
  clearedBy: BoardHolder.optional(),
});
export type BoardSnapshot = z.infer<typeof BoardSnapshot>;
export const BoardNoteUpdated = z.object({ type: z.literal("boardNote"), note: BoardNote });
export const BoardNoteGone = z.object({ type: z.literal("boardNoteGone"), id: itemId });
export const BoardStrokePart = z.object({
  type: z.literal("boardStrokePart"),
  id: itemId,
  color: StrokeColor,
  size: StrokeSize,
  points: NonEmptyBoardPoints,
});
export const BoardStrokeGone = z.object({ type: z.literal("boardStrokeGone"), id: itemId });
export const BoardResult = z.object({
  type: z.literal("boardResult"),
  ref,
  result: BoardOutcome,
  id: itemId.optional(),
  rev: rev.optional(),
});
/** O ponteiro de outra pessoa com o quadro aberto; null: some da tela, e o nome não importa. */
export const BoardCursorAt = z.object({ type: z.literal("boardCursor"), person: BoardHolder, at: cursorPoint.nullable() });
export const BoardClosed = z.object({ type: z.literal("boardClosed") });

/** Garante que a posição do post-it seja inteira e caiba inteira dentro do quadro (#119). */
export function clampNotePosition(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.min(BOARD_SIZE.width - NOTE_SIZE, Math.max(0, Math.round(x))),
    y: Math.min(BOARD_SIZE.height - NOTE_SIZE, Math.max(0, Math.round(y))),
  };
}
