import { describe, expect, it } from "vitest";
import { BoardUndo, UNDO_MAX } from "../src/board/board-undo";

describe("BoardUndo (#119)", () => {
  it("guarda no máximo 20 ações, descartando as mais antigas", () => {
    const undo = new BoardUndo();
    for (let i = 1; i <= 25; i++) undo.push({ kind: "addStroke", strokeId: i });
    expect(undo.size).toBe(UNDO_MAX);
    const ids: number[] = [];
    while (undo.canUndo) {
      const entry = undo.pop()!;
      if (entry.kind === "addStroke") ids.push(entry.strokeId);
    }
    expect(ids[0]).toBe(25);
    expect(ids.at(-1)).toBe(6);
    expect(ids).toHaveLength(20);
  });

  it("reaponta passos anteriores ao desfazer um apagar (post-it e traço) e atualiza expectedRev", () => {
    const undo = new BoardUndo();
    undo.push({ kind: "addNote", noteId: 1, expectedRev: 1 });
    undo.push({ kind: "editNote", noteId: 1, expectedRev: 2, prev: { x: 10, y: 20, color: "amarelo", text: "A" } });
    undo.push({ kind: "removeNote", oldId: 1, note: { x: 50, y: 60, color: "rosa", text: "B" } });

    // Desfaz removeNote -> servidor cria id 9 com rev 1.
    const poppedRemove = undo.pop();
    expect(poppedRemove?.kind).toBe("removeNote");
    undo.remapNoteId(1, 9, 1);

    // Passo anterior (editNote) agora aponta para id 9 com expectedRev 1.
    const poppedEdit = undo.pop();
    expect(poppedEdit).toEqual({
      kind: "editNote",
      noteId: 9,
      expectedRev: 1,
      prev: { x: 10, y: 20, color: "amarelo", text: "A" },
    });

    // Servidor confirma o undo de editNote com rev 2 -> passo addNote agora espera rev 2.
    undo.updateTopNoteRev(9, 2);
    expect(undo.pop()).toEqual({ kind: "addNote", noteId: 9, expectedRev: 2 });

    // Traço apagado e restaurado com id novo.
    undo.push({ kind: "addStroke", strokeId: 3 });
    undo.push({ kind: "eraseStroke", oldId: 3, stroke: { color: "azul", points: [10, 10, 20, 20] } });
    expect(undo.pop()?.kind).toBe("eraseStroke");
    undo.remapStrokeId(3, 12);
    expect(undo.pop()).toEqual({ kind: "addStroke", strokeId: 12 });
  });
});
