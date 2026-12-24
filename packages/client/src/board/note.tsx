import { BOARD_SIZE, NOTE_COLORS, NOTE_SIZE, NOTE_TEXT_MAX, type BoardNote, type NoteColor } from "@workforces/protocol";
import { useEffect, useRef } from "preact/hooks";
import { t } from "../i18n";
import { NOTE_HEX } from "./strokes";

const CONTROL_STRIP = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

/** Limpa caracteres de controle (mantendo `\n`) e corta em `NOTE_TEXT_MAX` letras (code points). */
export function sanitizeNoteText(raw: string): string {
  const cleaned = raw.replace(/\r\n?/g, "\n").replace(CONTROL_STRIP, "");
  const chars = Array.from(cleaned);
  return chars.length <= NOTE_TEXT_MAX ? cleaned : chars.slice(0, NOTE_TEXT_MAX).join("");
}

/** Calcula o tamanho de fonte proporcional à largura atual do post-it na tela para 200 letras nunca vazarem. */
function noteFontPx(noteWidthPx: number, text: string): number {
  const len = Array.from(text).length;
  const lines = text.split("\n").length;
  let ratio = 0.145;
  if (len > 140 || lines >= 7) ratio = 0.088;
  else if (len > 95 || lines >= 5) ratio = 0.102;
  else if (len > 55 || lines >= 4) ratio = 0.118;
  else if (len > 30 || lines >= 3) ratio = 0.132;
  return Math.max(9, Math.round(noteWidthPx * ratio));
}

export interface BoardNoteViewProps {
  note: BoardNote;
  meId: number;
  selected: boolean;
  editing: boolean;
  editText: string;
  surfaceWidth: number;
  surfaceHeight: number;
  interactive: boolean;
  onSelect(): void;
  onStartEdit(): void;
  onEditInput(text: string): void;
  onFinishEdit(): void;
  onDragStart(): boolean;
  onDragMove(x: number, y: number): void;
  onDragEnd(moved: boolean): void;
  onStepMove(dx: number, dy: number): void;
  onChangeColor(color: NoteColor): void;
  onRemove(): void;
}

/** Um post-it sobre o quadro branco: papel dobrado do tema, edição ao vivo, arrasto e controles de teclado (#119). */
export function BoardNoteView({
  note,
  meId,
  selected,
  editing,
  editText,
  surfaceWidth,
  surfaceHeight,
  interactive,
  onSelect,
  onStartEdit,
  onEditInput,
  onFinishEdit,
  onDragStart,
  onDragMove,
  onDragEnd,
  onStepMove,
  onChangeColor,
  onRemove,
}: BoardNoteViewProps) {
  const noteEl = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const drag = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    dragging: boolean;
    held: boolean;
  } | null>(null);

  const heldByOther = note.heldBy !== null && note.heldBy.id !== meId;
  const shownText = editing ? editText : note.text;
  const noteWidthPx = (NOTE_SIZE / BOARD_SIZE.width) * Math.max(320, surfaceWidth);
  const fontSize = noteFontPx(noteWidthPx, shownText);
  const barBelow = note.y < 80;

  useEffect(() => {
    if (!editing) return;
    const area = textareaRef.current;
    if (!area) return;
    area.focus();
    const len = area.value.length;
    area.setSelectionRange(len, len);
  }, [editing]);

  const handlePointerDown = (event: PointerEvent) => {
    if (!interactive || editing) return;
    if (event.button !== 0) return;
    event.stopPropagation();
    onSelect();
    if (heldByOther) {
      onDragStart(); // dispara o aviso "{name} está mexendo"
      return;
    }
    noteEl.current?.focus();
    drag.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: note.x,
      startY: note.y,
      dragging: false,
      held: false,
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const dxPx = event.clientX - d.startClientX;
    const dyPx = event.clientY - d.startClientY;
    if (!d.dragging && Math.hypot(dxPx, dyPx) < 4) return;
    if (!d.held) {
      if (!onDragStart()) {
        drag.current = null;
        return;
      }
      d.held = true;
      d.dragging = true;
    }
    const scaleX = surfaceWidth > 0 ? BOARD_SIZE.width / surfaceWidth : 1;
    const scaleY = surfaceHeight > 0 ? BOARD_SIZE.height / surfaceHeight : 1;
    onDragMove(d.startX + dxPx * scaleX, d.startY + dyPx * scaleY);
  };

  const finishPointer = (event: PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    drag.current = null;
    if (d.held) onDragEnd(d.dragging);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (editing) return;
    if (event.key === "Enter" && !event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      onStartEdit();
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && !event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      onRemove();
      return;
    }
    const step = event.shiftKey ? 50 : 20;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      onStepMove(-step, 0);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      onStepMove(step, 0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      onStepMove(0, -step);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      onStepMove(0, step);
    }
  };

  return (
    <div
      class="board-note-wrap"
      data-note-id={note.id}
      style={{
        left: `${(note.x / BOARD_SIZE.width) * 100}%`,
        top: `${(note.y / BOARD_SIZE.height) * 100}%`,
        width: `${(NOTE_SIZE / BOARD_SIZE.width) * 100}%`,
        height: `${(NOTE_SIZE / BOARD_SIZE.height) * 100}%`,
        zIndex: editing ? 10 : selected ? 5 : 2,
      }}
    >
      {selected && !editing && !heldByOther && (
        <div
          class={barBelow ? "board-note-bar is-below" : "board-note-bar"}
          role="toolbar"
          aria-label={t("board.newNote")}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {NOTE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              class={note.color === color ? "board-note-swatch is-on" : "board-note-swatch"}
              style={{ backgroundColor: NOTE_HEX[color] }}
              aria-label={t("board.noteColor", { color: t(`board.color.${color}`) })}
              aria-pressed={note.color === color}
              onClick={() => onChangeColor(color)}
            />
          ))}
          <button type="button" class="board-note-remove" onClick={onRemove}>
            {t("board.remove")}
          </button>
        </div>
      )}

      <div
        ref={noteEl}
        role="button"
        tabIndex={0}
        aria-label={shownText.trim() || t("board.emptyNoteLabel")}
        aria-pressed={selected}
        class={[
          "wf-postit",
          `wf-p-${note.color}`,
          "board-note",
          selected ? "is-selected" : "",
          heldByOther ? "is-held-other" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onFocus={() => onSelect()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onDblClick={(event) => {
          if (!interactive || editing) return;
          event.stopPropagation();
          onStartEdit();
        }}
        onKeyDown={handleKeyDown}
      >
        {editing ? (
          <textarea
            ref={textareaRef}
            class="board-note-editor"
            style={{ fontSize: `${fontSize}px` }}
            value={editText}
            placeholder={t("board.notePlaceholder")}
            aria-label={t("board.notePlaceholder")}
            onPointerDown={(event) => event.stopPropagation()}
            onInput={(event) => {
              const target = event.currentTarget;
              const clean = sanitizeNoteText(target.value);
              if (target.value !== clean) target.value = clean;
              onEditInput(clean);
            }}
            onBlur={() => onFinishEdit()}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                onFinishEdit();
                requestAnimationFrame(() => noteEl.current?.focus());
                return;
              }
              // Ctrl+Z e setas dentro do texto pertencem ao textarea, nunca ao quadro ou ao jogo.
              event.stopPropagation();
            }}
          />
        ) : (
          <div class="board-note-body" style={{ fontSize: `${fontSize}px` }}>
            {shownText}
          </div>
        )}
      </div>

      {heldByOther && note.heldBy && <span class="board-note-holder">{t("board.editing", { name: note.heldBy.name })}</span>}
    </div>
  );
}
