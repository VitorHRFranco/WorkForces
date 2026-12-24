import { BOARD_SIZE, NOTE_SIZE, clampNotePosition, type NoteColor } from "@workforces/protocol";
import type { Ref } from "preact";
import { useLayoutEffect, useState } from "preact/hooks";
import type { BoardCursors } from "./board-cursors";

/** Onde fica o post-it levado pelo ponteiro: centrado nele, sem sair do quadro. É ali que o clique o coloca. */
export function carriedNoteAt(pointer: { x: number; y: number }): { x: number; y: number } {
  return clampNotePosition(pointer.x - NOTE_SIZE / 2, pointer.y - NOTE_SIZE / 2);
}

const percent = ({ x, y }: { x: number; y: number }) => ({ left: `${(x / BOARD_SIZE.width) * 100}%`, top: `${(y / BOARD_SIZE.height) * 100}%` });

/** O post-it no ponteiro, ainda sem colocar; `at` null começa escondido. */
export function CarriedNote({ color, at, innerRef }: { color: NoteColor; at: { x: number; y: number } | null; innerRef?: Ref<HTMLDivElement> }) {
  return (
    <div
      ref={innerRef}
      class={`wf-postit wf-p-${color} board-note board-note-carried`}
      style={{ width: `${(NOTE_SIZE / BOARD_SIZE.width) * 100}%`, height: `${(NOTE_SIZE / BOARD_SIZE.height) * 100}%`, ...(at ? percent(carriedNoteAt(at)) : {}) }}
    />
  );
}

/** Leva o post-it (ou o esconde) sem passar pelo estado. */
export function moveCarriedNote(el: HTMLElement, pointer: { x: number; y: number } | null): void {
  if (pointer) Object.assign(el.style, percent(carriedNoteAt(pointer)));
  el.style.visibility = pointer ? "visible" : "hidden";
}

/** Os ponteiros das outras pessoas, com a cor e o nome de cada uma, por cima do quadro (#119). */
export function CursorLayer({ cursors }: { cursors: BoardCursors }) {
  const [, redraw] = useState(0);
  useLayoutEffect(() => cursors.subscribe(() => redraw((current) => current + 1)), [cursors]);
  const list = cursors.list;
  return (
    <div class="board-cursors" aria-hidden="true">
      {list.map((cursor) => cursor.note && <CarriedNote key={`note-${cursor.id}`} color={cursor.note} at={cursor} />)}
      {list.map((cursor) => {
        // Perto da borda, o nome vira para dentro.
        const side = `${cursor.x > BOARD_SIZE.width - 260 ? " is-left" : ""}${cursor.y > BOARD_SIZE.height - 90 ? " is-up" : ""}`;
        return (
          <div key={cursor.id} class={`board-cursor${side}`} style={percent(cursor)}>
            <svg width="18" height="22" viewBox="0 0 18 22">
              <path d="M1.5 1.5v16l4.3-3.9 2.8 6.6 3.2-1.4-2.8-6.4h6z" fill={cursor.color} stroke="#fff" stroke-width="1.6" stroke-linejoin="round" />
            </svg>
            <span style={{ backgroundColor: cursor.color }}>{cursor.name}</span>
          </div>
        );
      })}
    </div>
  );
}
