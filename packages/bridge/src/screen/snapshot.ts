import type { IBufferLine, Terminal } from "@xterm/headless";
import { LIMITS } from "@workforces/protocol";
import { findMaskRanges, type MaskPattern, type Range } from "../masking/mask.js";
import { serializeRow } from "./serialize.js";

export interface Snapshot {
  cols: number;
  rows: number;
  cursor: { x: number; y: number; visible: boolean };
  /** Quantas linhas a tela está acima do fim do histórico (#170); ausente = no fim. */
  back?: number;
  lines: string[];
}

/** Distância máxima da borda direita para continuar a máscara na linha seguinte. */
export const CONTINUATION_MARGIN = 4;

/** Quantas linhas acima da tela, e abaixo dela com o histórico rolado, o mascaramento analisa. */
export const LOOKBACK_ROWS = 100;
/** Com o histórico rolado (#170), a que distância da tela procurar o começo e o fim de uma chave privada: a tela pode parar no meio. */
const KEY_ROWS = 400;

/** Espaço, desenho de caixa (U+2500–U+257F) ou barra vertical. */
const BORDER = /[\s\u2500-\u257F|]/;
const KEY_MARKER = /-----(BEGIN|END) [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/g;

/** Uma linha da tela lida uma vez só por foto: os passos abaixo a consultam várias vezes, e a ponte tira até 60 por segundo. */
interface Row {
  readonly line: IBufferLine;
  readonly isWrapped: boolean;
  /** Texto de cada célula ("" = vazia); pode ter menos células que a tela. */
  readonly chars: readonly string[];
  readonly widths: readonly number[];
  /** Primeira e última coluna com conteúdo (sem contar vazios e bordas); `cols` e -1 se não houver. */
  readonly firstContent: number;
  readonly lastContent: number;
}

type RowAt = (row: number) => Row | undefined;
type LineAt = (row: number) => IBufferLine | undefined;

/**
 * Os trechos a mascarar de um texto só dependem do texto e dos padrões, e quase toda a tela se repete de uma foto para a
 * outra: guarda os da foto anterior, para não passar todos os padrões em todas as linhas de novo.
 */
export class MaskCache {
  private previous = new Map<string, Range[]>();
  private current = new Map<string, Range[]>();
  private patterns: readonly MaskPattern[] = [];

  /** Começa uma foto: o que a anterior não usou sai da memória, e padrões novos invalidam tudo. */
  begin(patterns: readonly MaskPattern[]): void {
    const same = patterns.length === this.patterns.length && patterns.every((pattern, i) => pattern === this.patterns[i]);
    this.previous = same ? this.current : new Map();
    this.current = new Map();
    this.patterns = [...patterns];
  }

  ranges(text: string): Range[] {
    const known = this.current.get(text) ?? this.previous.get(text) ?? findMaskRanges(text, this.patterns);
    this.current.set(text, known);
    return known;
  }
}

interface CellRef {
  row: number;
  col: number;
  width: number;
}

interface KeyMarker {
  kind: "BEGIN" | "END";
  row: number;
  endRow: number;
}

export function takeSnapshot(term: Terminal, patterns: readonly MaskPattern[], cursorVisible: boolean, cache = new MaskCache()): Snapshot {
  const cols = Math.min(term.cols, LIMITS.maxCols);
  const rows = Math.min(term.rows, LIMITS.maxRows);
  const buffer = term.buffer.active;
  const above = Math.min(LOOKBACK_ROWS, buffer.viewportY);
  // Com a tela rolada, um segredo pode começar na última linha dela e seguir abaixo.
  const back = buffer.baseY - buffer.viewportY;
  const total = above + rows + Math.min(LOOKBACK_ROWS, back);
  const first = buffer.viewportY - above;
  // Índice de janela: 0 … total-1 (linhas acima da tela + linhas visíveis + linhas abaixo dela).
  const window = Array.from({ length: total }, (_, w) => readRow(buffer.getLine(first + w), cols));
  const rowAt: RowAt = (w) => window[w];
  cache.begin(patterns);
  const masked = Array.from({ length: total }, () => new Set<number>());

  // 1. Padrões sobre linhas lógicas, em duas versões cujas máscaras se somam: só as linhas
  //    quebradas pelo terminal, e também as que encostam na borda (a TUI quebra palavras longas
  //    sem marcar a linha). A união pela borda tira o separador entre as linhas; a primeira
  //    versão garante que ela nunca desfaz uma máscara.
  const done = new Map<number, number>();
  const maskGroup = (start: number, end: number) => {
    // O mesmo grupo nas duas versões dá o mesmo texto: analisa uma vez só.
    if (done.get(start) === end) return;
    done.set(start, end);
    maskLogicalLine(rowAt, start, end, cols, cache, masked);
  };
  forEachLogicalLine(rowAt, 0, total, maskGroup);
  forEachEdgeJoinedLine(rowAt, total, cols, maskGroup);

  // 2. Blocos de chave privada, detectados sobre as linhas lógicas.
  const lineAt: LineAt = (w) => (first + w < 0 ? undefined : buffer.getLine(first + w));
  const far = back > 0 ? KEY_ROWS - LOOKBACK_ROWS : 0;
  applyKeyMarkers(collectKeyMarkers(lineAt, Math.max(-far, -first), total + far, cols), cols, masked);

  // 3. Continuação: segredo que encosta na borda direita segue na linha de baixo.
  for (let row = 0; row + 1 < total; row++) {
    const lastContent = rowAt(row)?.lastContent ?? -1;
    if (lastContent >= cols - CONTINUATION_MARGIN && masked[row]!.has(lastContent)) {
      maskFirstRun(rowAt(row + 1), cols, masked[row + 1]!);
    }
  }

  return {
    cols,
    rows,
    cursor: {
      x: Math.min(buffer.cursorX, cols - 1),
      y: Math.min(back + buffer.cursorY, rows - 1),
      visible: cursorVisible && (back === 0 || back + buffer.cursorY < rows),
    },
    ...(back > 0 ? { back } : {}),
    lines: Array.from({ length: rows }, (_, row) => serializeRow(rowAt(above + row)?.line, cols, masked[above + row])),
  };
}

function forEachLogicalLine(at: (row: number) => { readonly isWrapped: boolean } | undefined, from: number, to: number, fn: (start: number, end: number) => void): void {
  let start = from;
  while (start < to) {
    let end = start + 1;
    while (end < to && at(end)?.isWrapped) end++;
    fn(start, end);
    start = end;
  }
}

/** Como `forEachLogicalLine`, mas une também a linha seguinte quando a atual encosta na borda. */
function forEachEdgeJoinedLine(rowAt: RowAt, total: number, cols: number, fn: (start: number, end: number) => void): void {
  let start = 0;
  while (start < total) {
    let end = start + 1;
    while (end < total && (rowAt(end)?.isWrapped || (rowAt(end - 1)?.lastContent ?? -1) >= cols - CONTINUATION_MARGIN)) end++;
    fn(start, end);
    start = end;
  }
}

function maskLogicalLine(
  rowAt: RowAt,
  start: number,
  end: number,
  cols: number,
  cache: MaskCache,
  masked: Set<number>[],
): void {
  const parts: { row: number; line: Row; from: number; to: number }[] = [];
  let text = "";
  for (let row = start; row < end; row++) {
    const line = rowAt(row);
    if (!line) continue;
    // Linha unida por encostar na borda (não pelo terminal): começa no primeiro conteúdo.
    const from = row > start && !line.isWrapped ? line.firstContent : 0;
    // Se a próxima foi unida por encostar na borda, esta termina no último conteúdo.
    const next = row + 1 < end ? rowAt(row + 1) : undefined;
    const to = Math.min(next && !next.isWrapped ? line.lastContent + 1 : cols, line.chars.length);
    parts.push({ row, line, from, to });
    for (let col = from; col < to; col++) if (line.widths[col] !== 0) text += line.chars[col] || " ";
  }
  const ranges = cache.ranges(text);
  if (ranges.length === 0) return;

  const refs: CellRef[] = []; // refs[i] = célula de onde veio o code unit i de `text`
  for (const { row, line, from, to } of parts) {
    for (let col = from; col < to; col++) {
      const width = line.widths[col]!;
      if (width === 0) continue;
      const length = (line.chars[col] || " ").length;
      for (let i = 0; i < length; i++) refs.push({ row, col, width });
    }
  }
  for (const [from, to] of ranges) {
    for (let i = from; i < to; i++) {
      const ref = refs[i]!;
      for (let w = 0; w < ref.width; w++) masked[ref.row]!.add(ref.col + w);
    }
  }
}

/** Marcadores BEGIN/END de chave privada entre duas linhas, em ordem, com a linha em que começam e terminam. */
function collectKeyMarkers(lineAt: LineAt, from: number, to: number, cols: number): KeyMarker[] {
  const markers: KeyMarker[] = [];
  forEachLogicalLine(lineAt, from, to, (start, end) => {
    let text = "";
    const rowOfIndex: number[] = [];
    for (let row = start; row < end; row++) {
      const part = lineAt(row)?.translateToString(false, 0, cols) ?? "";
      for (let i = 0; i < part.length; i++) rowOfIndex.push(row);
      text += part;
    }
    for (const match of text.matchAll(KEY_MARKER)) {
      markers.push({
        kind: match[1] as "BEGIN" | "END",
        row: rowOfIndex[match.index]!,
        endRow: rowOfIndex[match.index + match[0].length - 1]!,
      });
    }
  });
  return markers;
}

/** BEGIN abre o bloco; END fecha. END sem BEGIN mascara desde o início da janela, e BEGIN sem END, até o fim dela. */
function applyKeyMarkers(markers: readonly KeyMarker[], cols: number, masked: Set<number>[]): void {
  const maskRows = (from: number, to: number): void => {
    for (let row = Math.max(0, from); row <= Math.min(to, masked.length - 1); row++) for (let col = 0; col < cols; col++) masked[row]!.add(col);
  };
  let openedAt: number | null = null;
  for (const marker of markers) {
    if (marker.kind === "BEGIN") {
      openedAt ??= marker.row;
    } else {
      maskRows(openedAt ?? 0, marker.endRow);
      openedAt = null;
    }
  }
  if (openedAt !== null) maskRows(openedAt, masked.length - 1);
}

function readRow(line: IBufferLine | undefined, cols: number): Row | undefined {
  if (!line) return undefined;
  const chars: string[] = [];
  const widths: number[] = [];
  let firstContent = cols;
  let lastContent = -1;
  let cell = line.getCell(0);
  for (let col = 0; col < cols && cell; col++) {
    const text = cell.getChars();
    chars.push(text);
    widths.push(cell.getWidth());
    if (text !== "" && !BORDER.test(text)) {
      if (firstContent === cols) firstContent = col;
      lastContent = col;
    }
    // Reaproveita o mesmo objeto: um novo por célula seriam milhares por foto.
    cell = line.getCell(col + 1, cell);
  }
  return { line, isWrapped: line.isWrapped, chars, widths, firstContent, lastContent };
}

function maskFirstRun(row: Row | undefined, cols: number, target: Set<number>): void {
  if (!row) return;
  for (let col = row.firstContent; col < Math.min(cols, row.chars.length); col++) {
    const chars = row.chars[col]!;
    if (row.widths[col] !== 0 && (chars === "" || BORDER.test(chars))) break;
    target.add(col);
  }
}
