import { BOARD_SIZE } from "@workforces/protocol";
import { useLayoutEffect, useState } from "preact/hooks";
import type { BoardCursors } from "./board-cursors";

/** Os ponteiros das outras pessoas, com a cor e o nome de cada uma, por cima do quadro (#119). */
export function CursorLayer({ cursors }: { cursors: BoardCursors }) {
  const [, redraw] = useState(0);
  useLayoutEffect(() => cursors.subscribe(() => redraw((current) => current + 1)), [cursors]);
  return (
    <div class="board-cursors" aria-hidden="true">
      {cursors.list.map(({ id, name, x, y, color }) => {
        // Perto da borda, o nome vira para dentro.
        const side = `${x > BOARD_SIZE.width - 260 ? " is-left" : ""}${y > BOARD_SIZE.height - 90 ? " is-up" : ""}`;
        return (
          <div key={id} class={`board-cursor${side}`} style={{ left: `${(x / BOARD_SIZE.width) * 100}%`, top: `${(y / BOARD_SIZE.height) * 100}%` }}>
            <svg width="18" height="22" viewBox="0 0 18 22">
              <path d="M1.5 1.5v16l4.3-3.9 2.8 6.6 3.2-1.4-2.8-6.4h6z" fill={color} stroke="#fff" stroke-width="1.6" stroke-linejoin="round" />
            </svg>
            <span style={{ backgroundColor: color }}>{name}</span>
          </div>
        );
      })}
    </div>
  );
}
