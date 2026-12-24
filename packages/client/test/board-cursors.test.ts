import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardCursors, CURSOR_COLORS, CURSOR_SEND_MS } from "../src/board/board-cursors";

beforeEach(() => void vi.useFakeTimers({ now: 10_000 }));
afterEach(() => void vi.useRealTimers());

describe("cursores do quadro (#119)", () => {
  it("manda no máximo 10 vezes por segundo, sempre a posição mais nova, e nada com o mouse parado", () => {
    const sent: unknown[] = [];
    const cursors = new BoardCursors((at) => sent.push(at) > 0);
    for (let i = 0; i < 100; i++) {
      cursors.move({ x: i * 3.4, y: 2000 });
      vi.advanceTimersByTime(10);
    }
    vi.advanceTimersByTime(CURSOR_SEND_MS);
    expect(sent.length).toBeLessThanOrEqual(12);
    expect(sent[0]).toEqual({ x: 0, y: 900 });
    expect(sent.at(-1)).toEqual({ x: 337, y: 900 });

    const before = sent.length;
    cursors.move({ x: 336.6, y: 950 });
    vi.advanceTimersByTime(5_000);
    expect(sent).toHaveLength(before);
    cursors.move(null);
    expect(sent.at(-1)).toBeNull();
  });

  it("cada pessoa tem nome e cor própria, que não muda; some ao sair e ao trocar de quadro", () => {
    const cursors = new BoardCursors(() => true);
    cursors.apply({ id: 2, name: "bia" }, { x: 1, y: 2 });
    cursors.apply({ id: 2 + CURSOR_COLORS.length, name: "caio" }, { x: 3, y: 4 });
    const [bia, caio] = cursors.list;
    expect(bia).toMatchObject({ name: "bia", x: 1, y: 2 });
    expect(caio!.color).not.toBe(bia!.color);
    cursors.apply({ id: 2, name: "bia" }, { x: 9, y: 9 });
    expect(cursors.list[0]).toEqual({ ...bia, x: 9, y: 9 });
    cursors.apply({ id: 2, name: "bia" }, null);
    expect(cursors.list.map((cursor) => cursor.name)).toEqual(["caio"]);
    cursors.reset();
    expect(cursors.list).toEqual([]);
  });

  it("o post-it levado no ponteiro vai junto com a posição e sai ao ser colocado, mesmo com o mouse parado", () => {
    const sent: unknown[] = [];
    const cursors = new BoardCursors((at) => sent.push(at) > 0);
    cursors.carry("rosa");
    expect(sent).toEqual([]);
    cursors.move({ x: 5, y: 6 });
    cursors.carry(null);
    vi.advanceTimersByTime(CURSOR_SEND_MS);
    expect(sent).toEqual([{ x: 5, y: 6, note: "rosa" }, { x: 5, y: 6 }]);

    cursors.apply({ id: 2, name: "bia" }, { x: 1, y: 2, note: "azul" });
    expect(cursors.list[0]!.note).toBe("azul");
    cursors.apply({ id: 2, name: "bia" }, { x: 1, y: 2 });
    expect(cursors.list[0]!.note).toBeUndefined();
  });

  it("fechar o quadro cancela o envio que esperava", () => {
    const sent: unknown[] = [];
    const cursors = new BoardCursors((at) => sent.push(at) > 0);
    cursors.move({ x: 1, y: 1 });
    cursors.move({ x: 2, y: 2 });
    cursors.reset();
    vi.advanceTimersByTime(1_000);
    expect(sent).toHaveLength(1);
  });
});
