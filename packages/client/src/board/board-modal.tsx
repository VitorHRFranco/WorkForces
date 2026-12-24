import { BOARD_SIZE, NOTE_COLORS, NOTE_SIZE, ERASER, PEN_COLORS, STROKE_SIZES, strokeWidth, type NoteColor, type PenColor, type StrokeSize } from "@workforces/protocol";
import { createPortal } from "preact/compat";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { nextFocusIndex } from "../office/focus-trap";
import { boardImage, loadNoteFont } from "./board-image";
import { STROKE_FLUSH_MS, type BoardNotice, type BoardState } from "./board-state";
import type { NoteValues } from "./board-undo";
import { CarriedNote, CursorLayer, carriedNoteAt, moveCarriedNote } from "./cursor-layer";
import { BoardNoteView } from "./note";
import { PEN_HEX, drawStroke } from "./strokes";
import "./board.css";

type BoardTool = "move" | "pen" | "eraser";

const TOAST_MS = 3_500;
const EDIT_FLUSH_MS = 500;
const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]), [role="button"][tabindex="0"]';

function noticeText(notice: BoardNotice): string {
  if (notice.kind === "full") return t("board.err.full");
  if (notice.kind === "changed") return t("board.err.changed");
  return t(notice.kind === "cleared" ? "board.cleared" : "board.editing", { name: notice.name });
}

export interface BoardModalProps {
  board: BoardState;
  meId: number;
  notice: { text: string; nonce: number } | null;
  onClose(): void;
}

/**
 * Janela do quadro branco da sala (#119): dois canvases (camada estática + traço vivo),
 * post-its interativos, barra de ferramentas com PostIt, desfazer e exportar PNG 3200×1800.
 */
export function BoardModal({ board, meId, notice, onClose }: BoardModalProps) {
  const [version, setVersion] = useState(0);
  useLayoutEffect(() => {
    const changed = () => setVersion((current) => current + 1);
    changed();
    return board.subscribe(changed);
  }, [board]);
  const [tool, setTool] = useState<BoardTool>("pen");
  /** A cor do post-it no ponteiro, à espera do lugar. Vale por cima da ferramenta: desistir volta para ela. */
  const [carrying, setCarrying] = useState<NoteColor | null>(null);
  const [penColor, setPenColor] = useState<PenColor>("preto");
  const [sizes, setSizes] = useState<{ pen: StrokeSize; eraser: StrokeSize }>({ pen: 2, eraser: 2 });
  const [selectedNoteId, setSelectedNoteId] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fontReady, setFontReady] = useState(false);
  useEffect(() => void loadNoteFont().then(() => setFontReady(true)), []);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);
  const [surfaceSize, setSurfaceSize] = useState({ width: 960, height: 540, dpr: window.devicePixelRatio || 1 });
  const pressedBackdrop = useRef(false);
  const titleId = useId();

  // Estado mutável de desenho/borracha/arrasto para evitar re-registros de listeners.
  const drawingPointer = useRef<number | null>(null);
  const eraserRing = useRef<HTMLDivElement>(null);
  const carriedNote = useRef<HTMLDivElement>(null);
  const dragInitial = useRef<Map<number, NoteValues>>(new Map());

  const showToast = useCallback((text: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast((current) => ({ text, key: (current?.key ?? 0) + 1 }));
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  useEffect(() => {
    if (notice) showToast(notice.text);
  }, [notice, showToast]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const carry = useCallback((color: NoteColor | null) => {
    setCarrying(color);
    board.cursors.carry(color);
  }, [board]);
  useEffect(() => () => board.cursors.carry(null), [board]);

  const pickTool = (next: BoardTool) => {
    carry(null);
    if (next !== "move") {
      if (board.editing) board.finishEditing();
      setSelectedNoteId(null);
    }
    setTool(next);
  };

  // Mantém a área do quadro exatamente em 16:9 cabendo na janela sem rolar.
  const measureSurface = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const availW = wrap.clientWidth;
    const availH = wrap.clientHeight;
    if (availW <= 0 || availH <= 0) return;
    const ratio = BOARD_SIZE.width / BOARD_SIZE.height;
    let width = availW;
    let height = width / ratio;
    if (height > availH) {
      height = availH;
      width = height * ratio;
    }
    setSurfaceSize({ width: Math.floor(width), height: Math.floor(height), dpr: window.devicePixelRatio || 1 });
  }, []);

  useEffect(() => {
    measureSurface();
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(measureSurface);
    observer.observe(wrap);
    addEventListener("resize", measureSurface);
    return () => {
      observer.disconnect();
      removeEventListener("resize", measureSurface);
    };
  }, [measureSurface]);

  const resolvedSelectedId = selectedNoteId === null ? null : board.resolveNoteId(selectedNoteId);

  // Se o post-it selecionado sumiu (apagado, quadro trocou), limpa a seleção.
  useEffect(() => {
    if (resolvedSelectedId !== null && !board.notes.some((n) => n.id === resolvedSelectedId)) {
      setSelectedNoteId(null);
    }
  }, [resolvedSelectedId, version, board]);

  // Se perdeu permissão de limpar, fecha a confirmação.
  useEffect(() => {
    if (!board.canClear) setConfirmClear(false);
  }, [board.canClear, version]);

  // Drena a fila (<= 20/s) e vigia timeout de 5 s.
  useEffect(() => {
    const id = setInterval(() => board.tick(Date.now()), 50);
    return () => clearInterval(id);
  }, [board]);

  // Envia pedaços do traço vivo a cada 100 ms enquanto a pessoa desenha.
  useEffect(() => {
    if (!board.liveStroke) return;
    const id = setInterval(() => board.flushStrokeChunk(false), STROKE_FLUSH_MS);
    return () => clearInterval(id);
  }, [board, board.liveStroke !== null]);

  // Enquanto escreve num post-it, o texto novo sai a cada 500 ms.
  useEffect(() => {
    if (!board.editing) return;
    const id = setInterval(() => board.flushEditingText(), EDIT_FLUSH_MS);
    return () => clearInterval(id);
  }, [board, board.editing !== null]);

  // Redesenha a camada estática SOMENTE quando `board.strokes` ou o tamanho/DPR mudam (não a cada ponto do traço vivo!).
  const strokesRef = board.strokes;
  useEffect(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const dpr = surfaceSize.dpr;
    const cssW = Math.max(1, canvas.clientWidth || surfaceSize.width - 12);
    const cssH = Math.max(1, canvas.clientHeight || surfaceSize.height - 12);
    const pxW = Math.max(1, Math.round(cssW * dpr));
    const pxH = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, pxW, pxH);
    const scale = pxW / BOARD_SIZE.width;
    for (const stroke of strokesRef) drawStroke(ctx, stroke, scale);
    if (board.liveStroke?.color === ERASER) drawStroke(ctx, board.liveStroke, scale);
  }, [strokesRef, surfaceSize]);

  // Redesenha apenas o traço vivo na camada superior.
  useEffect(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = surfaceSize.dpr;
    const cssW = Math.max(1, canvas.clientWidth || surfaceSize.width - 12);
    const cssH = Math.max(1, canvas.clientHeight || surfaceSize.height - 12);
    const pxW = Math.max(1, Math.round(cssW * dpr));
    const pxH = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, pxW, pxH);
    const live = board.liveStroke;
    if (!live) return;
    const scale = pxW / BOARD_SIZE.width;
    // A borracha tira direto da camada dos traços prontos; a caneta fica na de cima até terminar.
    const target = live.color === ERASER ? staticCanvasRef.current?.getContext("2d") : ctx;
    if (target) drawStroke(target, live, scale);
  }, [board.liveStroke, board.liveStroke?.points.length, version, surfaceSize]);

  // Foco preso no modal (Tab/Shift+Tab) e atalhos de teclado (Ctrl+Z, Esc).
  useEffect(() => {
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = dialogRef.current;
    if (box && !box.contains(document.activeElement)) {
      box.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    }
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !box) return;
      const visible = (el: HTMLElement) =>
        typeof el.checkVisibility === "function" ? el.checkVisibility({ visibilityProperty: true }) : el.offsetParent !== null;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => visible(el) || el === document.activeElement);
      if (items.length === 0) return;
      event.preventDefault();
      items[nextFocusIndex(items.length, items.indexOf(document.activeElement as HTMLElement), event.shiftKey)]!.focus();
    };
    document.addEventListener("keydown", onTab, true);
    return () => {
      document.removeEventListener("keydown", onTab, true);
      if (returnTo?.isConnected && returnTo !== document.body) returnTo.focus();
    };
  }, []);

  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "z") {
        // Dentro do textarea, Ctrl+Z desfaz o texto (o textarea já chama stopPropagation).
        if (event.target instanceof HTMLElement && event.target.tagName === "TEXTAREA") return;
        event.preventDefault();
        board.undoLast();
        return;
      }
      if (event.key === "Escape" && !event.repeat) {
        event.preventDefault();
        if (confirmClear) {
          setConfirmClear(false);
          return;
        }
        if (carrying) {
          carry(null);
          return;
        }
        if (board.editing) {
          board.finishEditing();
          return;
        }
        onClose();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [board, confirmClear, carrying, carry, onClose]);

  const toBoardCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const el = surfaceRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    // Desconta a borda de 6px da moldura.
    const innerLeft = rect.left + el.clientLeft;
    const innerTop = rect.top + el.clientTop;
    const innerW = el.clientWidth;
    const innerH = el.clientHeight;
    if (innerW <= 0 || innerH <= 0) return null;
    return {
      x: ((clientX - innerLeft) / innerW) * BOARD_SIZE.width,
      y: ((clientY - innerTop) / innerH) * BOARD_SIZE.height,
    };
  };

  const handleSurfacePointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    if (board.editing) board.finishEditing();
    setConfirmClear(false);

    // O post-it no ponteiro só fica ao soltar o botão (handleSurfacePointerEnd).
    if (carrying || tool === "move") {
      setSelectedNoteId(null);
      return;
    }

    const pt = toBoardCoords(event.clientX, event.clientY);
    if (!pt) return;
    setSelectedNoteId(null);

    if (!board.beginStroke(tool === "pen" ? penColor : ERASER, pt.x, pt.y, sizes[tool])) return;
    drawingPointer.current = event.pointerId;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  /** O círculo da borracha e o post-it a colocar seguem o ponteiro sem passar pelo estado. */
  const followPointer = (event: PointerEvent) => {
    if (carriedNote.current) moveCarriedNote(carriedNote.current, toBoardCoords(event.clientX, event.clientY));
    const ring = eraserRing.current;
    const el = surfaceRef.current;
    if (!ring || !el) return;
    const rect = el.getBoundingClientRect();
    ring.style.left = `${event.clientX - rect.left - el.clientLeft}px`;
    ring.style.top = `${event.clientY - rect.top - el.clientTop}px`;
    ring.style.visibility = "visible";
  };

  const handleSurfacePointerMove = (event: PointerEvent) => {
    followPointer(event);
    if (drawingPointer.current === event.pointerId) {
      const pt = toBoardCoords(event.clientX, event.clientY);
      if (pt) board.appendStrokePoint(pt.x, pt.y);
    }
  };

  const handleSurfacePointerEnd = (event: PointerEvent) => {
    if (carrying) {
      const pt = toBoardCoords(event.clientX, event.clientY);
      if (event.type === "pointerup" && event.button === 0 && pt) placeNote(carrying, carriedNoteAt(pt));
      return;
    }
    if (drawingPointer.current === event.pointerId) {
      drawingPointer.current = null;
      board.endStroke();
    }
  };

  /** Coloca o post-it e já abre para escrever. */
  const placeNote = (color: NoteColor, at: { x: number; y: number }) => {
    pickTool("move");
    const id = board.addNote(at.x, at.y, color, "", { autoEdit: true });
    if (id !== null) setSelectedNoteId(id);
  };

  const handleNewNote = (color: NoteColor, event: MouseEvent) => {
    if (!board.loaded) return;
    if (board.editing) board.finishEditing();
    // Pelo teclado não há ponteiro: vai para o centro, e as setas movem depois.
    if (event.detail === 0) return placeNote(color, carriedNoteAt({ x: BOARD_SIZE.width / 2, y: BOARD_SIZE.height / 2 }));
    setSelectedNoteId(null);
    carry(carrying === color ? null : color);
  };

  const handleSaveImage = async () => {
    if (saving || !board.loaded) return;
    setSaving(true);
    try {
      const strokesToDraw = board.liveStroke
        ? [...board.strokes, { id: board.liveStroke.tempId, color: board.liveStroke.color, size: board.liveStroke.size, points: board.liveStroke.points }]
        : board.strokes;
      const bytes = await boardImage(board.notes, strokesToDraw);
      if (bridge?.board?.saveImage) {
        const res = await bridge.board.saveImage(bytes);
        if (res.status === "error") showToast(res.error);
      } else {
        // Fallback no navegador puro (sem Electron): baixa o PNG.
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "image/png" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${t("board.saveFile")}.png`;
        link.click();
        URL.revokeObjectURL(url);
      }
    } catch {
      showToast(t("board.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const editingId = board.editing?.noteId ?? null;

  return createPortal(
    <div
      class="modal-backdrop board-backdrop"
      onMouseDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedBackdrop.current && event.target === event.currentTarget) {
          if (board.editing) board.finishEditing();
          onClose();
        }
        pressedBackdrop.current = false;
      }}
    >
      <div class="modal board-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialogRef}>
        <div class="board-header">
          <div class="board-header-text">
            <h2 id={titleId} class="wf-titulo">
              {t("board.title")}
            </h2>
            <p class={board.secret && !carrying ? "board-subtitle is-secret" : "board-subtitle"} role="status">
              {t(carrying ? "board.placeHint" : board.secret ? "board.secretSubtitle" : "board.subtitle")}
            </p>
          </div>
          <div class="board-header-actions">
            {confirmClear ? (
              <div class="board-clear-confirm" role="group" aria-label={t("board.clearConfirm")}>
                <span>{t("board.clearConfirm")}</span>
                <PostIt
                  paper="amarelo"
                  size="pequeno"
                  class="wf-botao"
                  label={t("board.clearYes")}
                  hint={null}
                  onClick={() => {
                    setConfirmClear(false);
                    board.clear();
                  }}
                >
                  {t("board.clearYes")}
                </PostIt>
                <PostIt
                  paper="escuro-2"
                  size="pequeno"
                  class="wf-botao"
                  label={t("common.cancel")}
                  hint={null}
                  onClick={() => setConfirmClear(false)}
                  autoFocus
                >
                  {t("common.cancel")}
                </PostIt>
              </div>
            ) : (
              <>
                <PostIt
                  paper="escuro-2"
                  size="pequeno"
                  class="wf-botao"
                  label={t("board.save")}
                  hint={null}
                  disabled={!board.loaded || saving}
                  onClick={() => void handleSaveImage()}
                >
                  {t("board.save")}
                </PostIt>
                {board.canClear && (
                  <PostIt
                    paper="escuro-2"
                    size="pequeno"
                    class="wf-botao"
                    label={t("board.clear")}
                    hint={null}
                    disabled={!board.loaded}
                    onClick={() => setConfirmClear(true)}
                  >
                    {t("board.clear")}
                  </PostIt>
                )}
              </>
            )}
            <PostIt
              paper="escuro-2"
              size="pequeno"
              class="modal-close"
              label={t("modal.close")}
              onClick={() => {
                if (board.editing) board.finishEditing();
                onClose();
              }}
            >
              <Icon name="fechar" size={18} />
            </PostIt>
          </div>
        </div>

        <div class="board-stage-wrap" ref={wrapRef}>
          <div
            ref={surfaceRef}
            class={`board-surface tool-${carrying ? "note" : tool}`}
            style={{ width: `${surfaceSize.width}px`, height: `${surfaceSize.height}px` }}
            // Na descida do evento: vale também por cima de um post-it, que segura o próprio ponteiro.
            onPointerMoveCapture={(event) => board.cursors.move(toBoardCoords(event.clientX, event.clientY))}
            onPointerDown={handleSurfacePointerDown}
            onPointerMove={handleSurfacePointerMove}
            onPointerUp={handleSurfacePointerEnd}
            onPointerCancel={handleSurfacePointerEnd}
            onPointerLeave={() => {
              board.cursors.move(null);
              if (eraserRing.current) eraserRing.current.style.visibility = "hidden";
              if (carriedNote.current) moveCarriedNote(carriedNote.current, null);
            }}
          >
            <canvas ref={staticCanvasRef} class="board-canvas board-canvas-static" />
            <canvas ref={liveCanvasRef} class="board-canvas board-canvas-live" />
            {tool === "eraser" && !carrying && (
              <div
                ref={eraserRing}
                class="board-eraser-ring"
                style={{ width: `${(strokeWidth(ERASER, sizes.eraser) / BOARD_SIZE.width) * 100}%` }}
              />
            )}
            <div class={tool === "move" && !carrying ? "board-notes" : "board-notes is-passthrough"}>
              {board.notes.map((note) => {
                const noteKey = board.noteKey(note.id);
                return (
                  <BoardNoteView
                    key={noteKey}
                    note={note}
                    meId={meId}
                    selected={resolvedSelectedId === note.id}
                    editing={editingId === note.id}
                    editText={editingId === note.id ? (board.editing?.text ?? note.text) : note.text}
                    surfaceWidth={surfaceSize.width - 12}
                    surfaceHeight={surfaceSize.height - 12}
                    fontReady={fontReady}
                    interactive={tool === "move" && !carrying}
                    onSelect={() => setSelectedNoteId(note.id)}
                    onStartEdit={() => {
                      if (board.editing && board.editing.noteId !== note.id) board.finishEditing();
                      board.startEditing(note.id);
                    }}
                    onEditInput={(text) => board.updateEditingDraft(text)}
                    onFinishEdit={() => board.finishEditing()}
                    onDragStart={() => {
                      const ok = board.holdNote(note.id);
                      if (ok) {
                        dragInitial.current.set(noteKey, { x: note.x, y: note.y, color: note.color, text: note.text });
                      }
                      return ok;
                    }}
                    onDragMove={(x, y) => {
                      board.setNote(note.id, { x, y }, { useRev: false });
                    }}
                    onDragEnd={(moved) => {
                      const prev = dragInitial.current.get(noteKey);
                      dragInitial.current.delete(noteKey);
                      if (moved && prev) board.recordNoteMoveUndo(note.id, prev);
                      board.dropNote(note.id);
                    }}
                    onStepMove={(dx, dy) => {
                      const prev: NoteValues = { x: note.x, y: note.y, color: note.color, text: note.text };
                      board.setNote(note.id, { x: note.x + dx, y: note.y + dy }, { useRev: true, recordUndoPrev: prev });
                    }}
                    onChangeColor={(color) => {
                      const prev: NoteValues = { x: note.x, y: note.y, color: note.color, text: note.text };
                      board.setNote(note.id, { color }, { useRev: true, recordUndoPrev: prev });
                    }}
                    onRemove={() => {
                      board.removeNote(note.id);
                      setSelectedNoteId(null);
                    }}
                  />
                );
              })}
            </div>
            <CursorLayer cursors={board.cursors} />
            {carrying && <CarriedNote color={carrying} at={null} innerRef={carriedNote} />}
            {toast && (
              // Chave nova a cada aviso: a animação recomeça.
              <div key={toast.key} class="board-toast" role="alert" style={{ animationDuration: `${TOAST_MS}ms` }}>
                {toast.text}
              </div>
            )}
          </div>
        </div>

        <div class="board-toolbar" role="toolbar" aria-label={t("board.title")}>
          <PostIt
            paper={tool === "move" && !carrying ? "amarelo" : "escuro-2"}
            size="pequeno"
            chosen={tool === "move" && !carrying}
            class="wf-botao"
            label={t("board.tool.move")}
            hint={null}
            onClick={() => pickTool("move")}
          >
            {t("board.tool.move")}
          </PostIt>
          <PostIt
            paper={tool === "pen" && !carrying ? "amarelo" : "escuro-2"}
            size="pequeno"
            chosen={tool === "pen" && !carrying}
            class="wf-botao"
            label={t("board.tool.pen")}
            hint={null}
            onClick={() => pickTool("pen")}
          >
            {t("board.tool.pen")}
          </PostIt>
          <PostIt
            paper={tool === "eraser" && !carrying ? "amarelo" : "escuro-2"}
            size="pequeno"
            chosen={tool === "eraser" && !carrying}
            class="wf-botao"
            label={t("board.tool.eraser")}
            hint={null}
            onClick={() => pickTool("eraser")}
          >
            {t("board.tool.eraser")}
          </PostIt>

          <span class="board-sep" aria-hidden="true" />

          {PEN_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              class={penColor === color ? "board-pen-swatch is-on" : "board-pen-swatch"}
              style={{ backgroundColor: PEN_HEX[color] }}
              aria-label={t("board.penColor", { color: t(`board.color.${color}`) })}
              aria-pressed={penColor === color}
              onClick={() => {
                setPenColor(color);
                pickTool("pen");
              }}
            />
          ))}

          <span class="board-sep" aria-hidden="true" />

          {STROKE_SIZES.map((size) => {
            const target = tool === "eraser" ? "eraser" : "pen";
            return (
              <button
                key={size}
                type="button"
                class={sizes[target] === size ? "board-size is-on" : "board-size"}
                aria-label={t("board.size", { size: t(`board.size.${size}`) })}
                aria-pressed={sizes[target] === size}
                onClick={() => {
                  setSizes({ ...sizes, [target]: size });
                  pickTool(target);
                }}
              >
                <span class={`board-size-dot is-${size}`} />
              </button>
            );
          })}

          <span class="board-sep" aria-hidden="true" />

          <span class="board-new-label">{t("board.newNote")}</span>
          {NOTE_COLORS.map((color) => (
            <PostIt
              key={color}
              paper={color}
              class="board-mini-note"
              chosen={carrying === color}
              label={t("board.newNoteColor", { color: t(`board.color.${color}`) })}
              disabled={!board.loaded}
              onClick={(event) => handleNewNote(color, event)}
            >
              {null}
            </PostIt>
          ))}

          <span class="board-sep" aria-hidden="true" />

          <PostIt
            paper="escuro-2"
            size="pequeno"
            class="wf-botao"
            label={t("board.undo")}
            hint={null}
            disabled={!board.canUndo}
            onClick={() => board.undoLast()}
          >
            {t("board.undo")}
          </PostIt>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export { noticeText };
