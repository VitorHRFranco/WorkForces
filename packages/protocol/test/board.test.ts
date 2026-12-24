import { describe, expect, it } from "vitest";
import {
  BOARD_POINTS_MAX,
  BOARD_SIZE,
  ClientToServer,
  FEATURE_BOARD,
  HOLD_IDLE_MS,
  INK_POINTS_MAX,
  INK_STROKES_MAX,
  NOTE_COLORS,
  NOTE_SIZE,
  NOTE_TEXT_MAX,
  NOTES_MAX,
  PEN_COLORS,
  STROKE_POINTS_MAX,
  STROKES_MAX,
  ServerToClient,
  type BoardNote,
  type BoardStroke,
} from "../src/index.js";

describe("protocolo do quadro branco (#119)", () => {
  it("constantes e recurso anunciado", () => {
    expect(FEATURE_BOARD).toBe("board");
    expect(BOARD_SIZE).toEqual({ width: 1600, height: 900 });
    expect(NOTE_SIZE).toBe(200);
    expect(NOTE_COLORS).toEqual(["amarelo", "rosa", "azul", "verde", "laranja", "roxo"]);
    expect(PEN_COLORS).toEqual(["preto", "vermelho", "azul", "verde"]);
    expect(NOTES_MAX).toBe(100);
    expect(NOTE_TEXT_MAX).toBe(200);
    expect(INK_STROKES_MAX).toBe(500);
    expect(STROKES_MAX).toBe(700);
    expect(STROKE_POINTS_MAX).toBe(400);
    expect(INK_POINTS_MAX).toBe(30_000);
    expect(BOARD_POINTS_MAX).toBe(36_000);
    expect(HOLD_IDLE_MS).toBe(60_000);
  });

  it("mensagens de abertura, fechamento, post-its, borracha e limpeza", () => {
    expect(ClientToServer.safeParse({ type: "boardOpen", room: "reuniao" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardOpen", room: "" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardOpen", room: "x".repeat(41) }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardClose" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardClear", board: 1 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardClear" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardClear", board: 0 }).success).toBe(false);

    expect(ClientToServer.safeParse({ type: "boardNoteHold", board: 1, id: 1 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardNoteHold", id: 1 }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardNoteHold", board: 1, id: 0 }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardNoteDrop", board: 1, id: 2 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardNoteDrop", id: 2 }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardNoteDrop", board: 1, id: -1 }).success).toBe(false);

    expect(ClientToServer.safeParse({ type: "boardNoteRemove", board: 1, ref: 1, id: 2 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardNoteRemove", board: 1, ref: 1, id: 2, rev: 3 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardNoteRemove", ref: 1, id: 2 }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardNoteRemove", board: 1, ref: 0, id: 2 }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardNoteRemove", board: 1, ref: 1, id: 2, rev: 0 }).success).toBe(false);

    expect(ClientToServer.safeParse({ type: "boardErase", board: 1, ref: 5, id: 9 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardErase", ref: 5, id: 9 }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardErase", board: 1, ref: 5, id: 0 }).success).toBe(false);
  });

  it("post-it: aceita texto vazio, quebra de linha e 200 letras (inclusive emoji); recusa controle, cor desconhecida e texto longo demais", () => {
    const add = (overrides: Record<string, unknown> = {}) =>
      ClientToServer.safeParse({
        type: "boardNoteAdd",
        board: 1,
        ref: 1,
        x: 100,
        y: 200,
        color: "amarelo",
        text: "Ideia\ncom duas linhas",
        ...overrides,
      }).success;

    for (const color of NOTE_COLORS) expect(add({ color })).toBe(true);
    expect(add({ text: "" })).toBe(true);
    expect(add({ text: "   " })).toBe(true);
    expect(add({ text: "a\nb\nc" })).toBe(true);
    expect(add({ text: "é".repeat(NOTE_TEXT_MAX) })).toBe(true);
    expect(add({ text: "😀".repeat(NOTE_TEXT_MAX) })).toBe(true);
    // Posições fora da área são aceitas no protocolo para o servidor corrigir (clamp).
    expect(add({ x: -50, y: 2000 })).toBe(true);

    // Sem board ou board inválido é recusado.
    expect(add({ board: undefined })).toBe(false);
    expect(add({ board: 0 })).toBe(false);

    // Cor desconhecida e não-finitos são recusados.
    expect(add({ color: "preto" })).toBe(false);
    expect(add({ color: "dourado" })).toBe(false);
    expect(add({ x: Number.NaN })).toBe(false);
    expect(add({ y: Number.POSITIVE_INFINITY })).toBe(false);

    // Texto longo demais (em letras/code points) e caracteres de controle (exceto \n) são recusados.
    for (const bad of [
      "a".repeat(NOTE_TEXT_MAX + 1),
      "😀".repeat(NOTE_TEXT_MAX + 1),
      "a\x00b",
      "a\tb",
      "a\rb",
      "a\x1fb",
      "a\x7fb",
      "a\u0085b",
      "a\u2028b",
      "a\u2029b",
      "abc\u202e",
      "abc\u2066",
      "\ud800",
    ]) {
      expect(add({ text: bad }), JSON.stringify(bad)).toBe(false);
    }

    // boardNoteSet com campos opcionais e mesmas regras de cor/texto.
    expect(ClientToServer.safeParse({ type: "boardNoteSet", board: 1, ref: 2, id: 1, rev: 1, x: 50, y: 60 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardNoteSet", board: 1, ref: 2, id: 1, color: "rosa", text: "linha 1\nlinha 2" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "boardNoteSet", ref: 2, id: 1, x: 50 }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardNoteSet", board: 1, ref: 2, id: 1, color: "cinza" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardNoteSet", board: 1, ref: 2, id: 1, text: "x\x00y" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "boardNoteSet", board: 1, ref: 2, id: 1, text: "a".repeat(NOTE_TEXT_MAX + 1) }).success).toBe(false);
  });

  it("traço: aceita pontos inteiros em número par dentro do quadro e recusa ímpar, decimal, fora do quadro, cor desconhecida e excesso", () => {
    const stroke = (overrides: Record<string, unknown> = {}) =>
      ClientToServer.safeParse({
        type: "boardStroke",
        board: 1,
        ref: 3,
        color: "preto",
        size: 2,
        points: [0, 0, 1600, 900],
        done: false,
        ...overrides,
      }).success;

    for (const color of [...PEN_COLORS, "borracha"]) expect(stroke({ color })).toBe(true);
    for (const size of [1, 2, 3, 4]) expect(stroke({ size })).toBe(true);
    for (const size of [0, 5, 1.5, undefined]) expect(stroke({ size })).toBe(false);
    expect(stroke({ points: [10, 20], done: true })).toBe(true);
    // Fechar um traço já enviado sem novos pontos.
    expect(stroke({ points: [], done: true })).toBe(true);
    // Máximo de pontos num único pedaço: STROKE_POINTS_MAX pares.
    expect(stroke({ points: Array.from({ length: STROKE_POINTS_MAX * 2 }, (_, i) => (i % 2 === 0 ? 10 : 20)) })).toBe(true);

    expect(stroke({ board: undefined })).toBe(false);
    // Sem pontos novos só faz sentido ao terminar (done: true).
    expect(stroke({ points: [], done: false })).toBe(false);
    // Número ímpar de pontos.
    expect(stroke({ points: [10, 20, 30] })).toBe(false);
    expect(stroke({ points: [10] })).toBe(false);
    // Pontos não inteiros.
    expect(stroke({ points: [10.5, 20] })).toBe(false);
    expect(stroke({ points: [10, Number.NaN] })).toBe(false);
    // Ponto fora do quadro (x: 0..1600, y: 0..900).
    expect(stroke({ points: [-1, 10] })).toBe(false);
    expect(stroke({ points: [1601, 10] })).toBe(false);
    expect(stroke({ points: [10, -1] })).toBe(false);
    expect(stroke({ points: [10, 901] })).toBe(false);
    // Mais que STROKE_POINTS_MAX pontos.
    expect(stroke({ points: Array.from({ length: (STROKE_POINTS_MAX + 1) * 2 }, () => 0) })).toBe(false);
    // Cor desconhecida.
    expect(stroke({ color: "amarelo" })).toBe(false);
    expect(stroke({ color: "roxo" })).toBe(false);
  });

  it("mensagens do servidor: board, boardNote, boardNoteGone, boardStrokePart, boardStrokeGone, boardResult e boardClosed", () => {
    const note: BoardNote = {
      id: 1,
      rev: 2,
      x: 100,
      y: 200,
      color: "amarelo",
      text: "Oi\nmundo",
      heldBy: { id: 1, name: "ana" },
    };
    const stroke: BoardStroke = { id: 2, color: "azul", size: 2, points: [10, 20, 30, 40] };

    expect(
      ServerToClient.safeParse({
        type: "board",
        room: "reuniao",
        board: 1,
        secret: false,
        canClear: true,
        notes: [note, { ...note, id: 3, heldBy: null }],
        strokes: [stroke],
      }).success,
    ).toBe(true);
    expect(
      ServerToClient.safeParse({
        type: "board",
        room: "reuniao",
        secret: false,
        canClear: true,
        notes: [],
        strokes: [],
      }).success,
    ).toBe(false);

    expect(ServerToClient.safeParse({ type: "boardNote", note }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "boardNoteGone", id: 1 }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "boardStrokePart", id: 2, color: "vermelho", size: 2, points: [0, 0, 50, 50] }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "boardStrokePart", id: 2, color: "vermelho", size: 2, points: [0, 0, 50] }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "boardStrokeGone", id: 2 }).success).toBe(true);

    for (const result of ["ok", "held", "changed", "full"]) {
      expect(ServerToClient.safeParse({ type: "boardResult", ref: 1, result }).success).toBe(true);
    }
    expect(ServerToClient.safeParse({ type: "boardResult", ref: 1, result: "ok", id: 1, rev: 1 }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "boardResult", ref: 1, result: "erro" }).success).toBe(false);

    expect(ServerToClient.safeParse({ type: "boardClosed" }).success).toBe(true);
  });
});
