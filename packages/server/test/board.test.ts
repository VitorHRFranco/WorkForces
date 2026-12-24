import {
  INK_POINTS_MAX,
  BOARD_SIZE,
  HOLD_IDLE_MS,
  NOTE_SIZE,
  NOTES_MAX,
  STROKE_POINTS_MAX,
  INK_STROKES_MAX,
} from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { Board } from "../src/realtime/board.js";

const ANA = { id: 1, name: "ana" };
const BIA = { id: 2, name: "bia" };

describe("Board (#119)", () => {
  it("adiciona post-it corrigindo x e y para dentro da área, e os ids nunca se repetem nem depois de limpar", () => {
    const board = new Board();
    const a = board.add({ x: -50, y: 9999, color: "amarelo", text: "nota 1" });
    expect(a.result).toBe("ok");
    expect(a.id).toBe(1);
    expect(a.rev).toBe(1);
    expect(a.changed).toBe(true);
    expect(a.events).toEqual([
      {
        type: "boardNote",
        note: { id: 1, rev: 1, x: 0, y: BOARD_SIZE.height - NOTE_SIZE, color: "amarelo", text: "nota 1", heldBy: null },
      },
    ]);

    const b = board.add({ x: 1500.4, y: -12.8, color: "rosa", text: "nota 2" });
    expect(b.id).toBe(2);
    expect(board.snapshot().notes[1]).toMatchObject({ x: BOARD_SIZE.width - NOTE_SIZE, y: 0 });

    const s = board.stroke(ANA.id, { ref: 1, color: "preto", size: 2, points: [10, 10, 20, 20], done: true });
    expect(s.id).toBe(3);

    expect(board.clear()).toBe(true);
    expect(board.snapshot()).toEqual({ notes: [], strokes: [] });
    expect(board.clear()).toBe(false);

    // Após limpar, os ids continuam subindo.
    const c = board.add({ x: 100, y: 100, color: "azul", text: "depois" });
    expect(c.id).toBe(4);
    const s2 = board.stroke(ANA.id, { ref: 2, color: "vermelho", size: 2, points: [0, 0], done: true });
    expect(s2.id).toBe(5);
  });

  it("hold/drop/set/remove: post-it preso por ana recusa bia; livre aceita set só com rev certo; cada pessoa segura no máximo um", () => {
    const board = new Board();
    const n1 = board.add({ x: 10, y: 20, color: "amarelo", text: "A" });
    const n2 = board.add({ x: 30, y: 40, color: "verde", text: "B" });

    // Ana segura n1.
    const held1 = board.hold(ANA, n1.id!, 1000);
    expect(held1).toMatchObject([{ type: "boardNote", note: { id: n1.id, heldBy: ANA } }]);

    // Bia tenta segurar, editar ou apagar n1 -> recusado ("held").
    expect(board.hold(BIA, n1.id!, 1100)).toEqual([]);
    expect(board.set(BIA.id, { id: n1.id!, rev: 1, text: "invasão" }, 1100)).toEqual({
      result: "held",
      id: n1.id,
      rev: 1,
      events: [],
      changed: false,
    });
    expect(board.remove(BIA.id, n1.id!, 1)).toEqual({
      result: "held",
      id: n1.id,
      rev: 1,
      events: [],
      changed: false,
    });

    // Ana altera n1 enquanto segura (corrige x/y fora da área) e rev sobe.
    const setAna = board.set(ANA.id, { id: n1.id!, x: 2000, y: -5, color: "roxo", text: "A2" }, 2000);
    expect(setAna.result).toBe("ok");
    expect(setAna.rev).toBe(2);
    expect(setAna.events).toEqual([
      {
        type: "boardNote",
        note: { id: n1.id!, rev: 2, x: BOARD_SIZE.width - NOTE_SIZE, y: 0, color: "roxo", text: "A2", heldBy: ANA },
      },
    ]);

    // Ana segura n2 -> solta n1 automaticamente (máximo 1 post-it por pessoa).
    const held2 = board.hold(ANA, n2.id!, 3000);
    expect(held2).toHaveLength(2);
    expect(held2[0]).toMatchObject({ type: "boardNote", note: { id: n1.id, heldBy: null } });
    expect(held2[1]).toMatchObject({ type: "boardNote", note: { id: n2.id, heldBy: ANA } });

    // Agora n1 está livre: set sem rev ou com rev velho dá "changed"; com rev 2 (setas/desfazer) vale!
    expect(board.set(BIA.id, { id: n1.id!, x: 50 }, 3100)).toMatchObject({ result: "changed", id: n1.id, rev: 2 });
    expect(board.set(BIA.id, { id: n1.id!, rev: 1, x: 50 }, 3100)).toMatchObject({ result: "changed", id: n1.id, rev: 2 });
    const setFree = board.set(BIA.id, { id: n1.id!, rev: 2, x: 50, y: 60 }, 3100);
    expect(setFree.result).toBe("ok");
    expect(setFree.rev).toBe(3);
    expect(setFree.events[0]).toMatchObject({ type: "boardNote", note: { id: n1.id, rev: 3, x: 50, y: 60, heldBy: null } });

    // Remover com rev velho dá "changed"; com rev certo remove; remover de novo dá "changed".
    expect(board.remove(BIA.id, n1.id!, 2)).toMatchObject({ result: "changed", id: n1.id, rev: 3 });
    expect(board.remove(BIA.id, n1.id!, 3)).toEqual({
      result: "ok",
      id: n1.id,
      events: [{ type: "boardNoteGone", id: n1.id! }],
      changed: true,
    });
    expect(board.remove(BIA.id, n1.id!)).toEqual({ result: "changed", events: [], changed: false });
    expect(board.set(BIA.id, { id: n1.id!, rev: 3, text: "oi" }, 3200)).toEqual({ result: "changed", events: [], changed: false });

    // Bia não solta o post-it da Ana; Ana solta o próprio.
    expect(board.drop(BIA.id, n2.id!)).toEqual([]);
    expect(board.drop(ANA.id, n2.id!)).toMatchObject([{ type: "boardNote", note: { id: n2.id, heldBy: null } }]);
  });

  it("segurar renova com cada mudança e solta por tempo (HOLD_IDLE_MS) ou queda (release)", () => {
    const board = new Board();
    const n1 = board.add({ x: 10, y: 10, color: "amarelo", text: "" });
    board.hold(ANA, n1.id!, 10_000);

    // Aos 50s sem mexer, renova com um set.
    expect(board.expire(10_000 + HOLD_IDLE_MS - 10_000)).toEqual([]);
    expect(board.set(ANA.id, { id: n1.id!, text: "digitando" }, 60_000).result).toBe("ok");

    // 10s depois do início + 60s (70s) ainda não expirou porque renovou em 60s.
    expect(board.expire(70_000)).toEqual([]);
    expect(board.expire(60_000 + HOLD_IDLE_MS - 1)).toEqual([]);

    // Em 60_000 + HOLD_IDLE_MS solta.
    const expired = board.expire(60_000 + HOLD_IDLE_MS);
    expect(expired).toMatchObject([{ type: "boardNote", note: { id: n1.id, heldBy: null } }]);

    // Segurar de novo e cair (release) solta na hora.
    board.hold(BIA, n1.id!, 200_000);
    expect(board.release(BIA.id)).toMatchObject([{ type: "boardNote", note: { id: n1.id, heldBy: null } }]);
    expect(board.release(BIA.id)).toEqual([]);
  });

  it("traço em andamento: junta pedaços, um por pessoa, fica com o que tinha ao cair, ignora atrasados após limpar/apagar/sair", () => {
    const board = new Board();

    // Dois pedaços do mesmo ref formam um traço.
    const p1 = board.stroke(ANA.id, { ref: 10, color: "azul", size: 2, points: [10, 10, 20, 20], done: false });
    expect(p1.result).toBe("ok");
    expect(p1.id).toBe(1);
    const p2 = board.stroke(ANA.id, { ref: 10, color: "vermelho", size: 2, points: [30, 30], done: false });
    expect(p2.result).toBe("ok");
    expect(p2.id).toBe(1);
    // Mantém a cor original do traço.
    expect(p2.events).toEqual([{ type: "boardStrokePart", id: 1, color: "azul", size: 2, points: [30, 30] }]);

    // Ao cair (release), o traço fica com os pontos que já tinha e pedaço atrasado é ignorado sem criar traço novo.
    board.release(ANA.id);
    expect(board.snapshot().strokes).toEqual([{ id: 1, color: "azul", size: 2, points: [10, 10, 20, 20, 30, 30] }]);
    const lateAfterRelease = board.stroke(ANA.id, { ref: 10, color: "azul", size: 2, points: [40, 40], done: true });
    expect(lateAfterRelease).toEqual({ result: "changed", events: [], changed: false });
    expect(board.snapshot().strokes).toHaveLength(1);

    // Pedaço atrasado depois de apagar com a borracha é ignorado sem criar traço novo.
    const s2 = board.stroke(ANA.id, { ref: 11, color: "preto", size: 2, points: [5, 5], done: false });
    expect(board.erase(s2.id!).result).toBe("ok");
    expect(board.erase(s2.id!).result).toBe("changed");
    expect(board.stroke(ANA.id, { ref: 11, color: "preto", size: 2, points: [6, 6], done: true })).toEqual({
      result: "changed",
      events: [],
      changed: false,
    });
    expect(board.snapshot().strokes.find((s) => s.id === s2.id)).toBeUndefined();

    // Limpar encerra traços em andamento (e no servidor o número do quadro muda para barrar atrasados).
    board.stroke(ANA.id, { ref: 12, color: "verde", size: 2, points: [1, 1], done: false });
    expect(board.clear()).toBe(true);
    expect(board.snapshot().strokes).toEqual([]);

    // Um só traço em andamento por pessoa: começar ref 21 encerra ref 20 e pedaço atrasado de ref 20 é ignorado.
    const t20 = board.stroke(BIA.id, { ref: 20, color: "preto", size: 2, points: [10, 10], done: false });
    const t21 = board.stroke(BIA.id, { ref: 21, color: "vermelho", size: 2, points: [20, 20], done: false });
    expect(t21.id).not.toBe(t20.id);
    expect(board.stroke(BIA.id, { ref: 20, color: "preto", size: 2, points: [30, 30], done: true })).toEqual({
      result: "changed",
      events: [],
      changed: false,
    });
    expect(board.snapshot().strokes).toHaveLength(2);
    // Fechar traço em andamento com points vazio e done: true funciona.
    expect(board.stroke(BIA.id, { ref: 21, color: "vermelho", size: 2, points: [], done: true })).toEqual({
      result: "ok",
      id: t21.id,
      events: [],
      changed: false,
    });
  });

  it("limites: post-its, traços, pontos por traço e pontos totais (contando em andamento) dão full; apagar abre espaço", () => {
    const board = new Board();

    // 1) NOTES_MAX (100)
    let firstNoteId = 0;
    for (let i = 0; i < NOTES_MAX; i++) {
      const res = board.add({ x: 0, y: 0, color: "amarelo", text: "" });
      expect(res.result).toBe("ok");
      if (i === 0) firstNoteId = res.id!;
    }
    expect(board.add({ x: 0, y: 0, color: "amarelo", text: "" })).toEqual({ result: "full", events: [], changed: false });
    expect(board.remove(ANA.id, firstNoteId).result).toBe("ok");
    expect(board.add({ x: 0, y: 0, color: "amarelo", text: "" }).result).toBe("ok");

    // 2) STROKE_POINTS_MAX (400) em um único traço em andamento
    const pts200 = Array.from({ length: 200 * 2 }, () => 10);
    const started = board.stroke(ANA.id, { ref: 1, color: "preto", size: 2, points: pts200, done: false });
    expect(started.result).toBe("ok");
    expect(board.stroke(ANA.id, { ref: 1, color: "preto", size: 2, points: pts200, done: false }).result).toBe("ok");
    // 401º ponto no mesmo traço dá full.
    expect(board.stroke(ANA.id, { ref: 1, color: "preto", size: 2, points: [10, 10], done: true }).result).toBe("full");

    // 3) INK_STROKES_MAX (500), contando traço em andamento
    board.clear();
    let firstStrokeId = 0;
    for (let i = 0; i < INK_STROKES_MAX - 1; i++) {
      const res = board.stroke(ANA.id, { ref: i + 1, color: "preto", size: 2, points: [1, 1], done: true });
      expect(res.result).toBe("ok");
      if (i === 0) firstStrokeId = res.id!;
    }
    // 500º traço ainda em andamento ocupa a última vaga.
    const lastOpen = board.stroke(ANA.id, { ref: 999, color: "azul", size: 2, points: [2, 2], done: false });
    expect(lastOpen.result).toBe("ok");
    expect(board.stroke(BIA.id, { ref: 1, color: "preto", size: 2, points: [3, 3], done: true })).toEqual({
      result: "full",
      events: [],
      changed: false,
    });
    expect(board.erase(firstStrokeId).result).toBe("ok");
    expect(board.stroke(BIA.id, { ref: 2, color: "preto", size: 2, points: [3, 3], done: true }).result).toBe("ok");

    // 4) INK_POINTS_MAX (30_000), contando traço em andamento
    board.clear();
    const chunk = Array.from({ length: STROKE_POINTS_MAX * 2 }, () => 5);
    const fullStrokes = Math.floor(INK_POINTS_MAX / STROKE_POINTS_MAX); // 75 * 400 = 30_000
    let eraseId = 0;
    for (let i = 0; i < fullStrokes - 1; i++) {
      const res = board.stroke(ANA.id, { ref: i + 1, color: "preto", size: 2, points: chunk, done: true });
      expect(res.result).toBe("ok");
      if (i === 0) eraseId = res.id!;
    }
    // Último traço em andamento completa os 30_000 pontos.
    expect(board.stroke(ANA.id, { ref: 5000, color: "preto", size: 2, points: chunk, done: false }).result).toBe("ok");
    expect(board.stroke(BIA.id, { ref: 1, color: "preto", size: 2, points: [1, 1], done: true })).toEqual({
      result: "full",
      events: [],
      changed: false,
    });
    expect(board.erase(eraseId).result).toBe("ok");
    expect(board.stroke(BIA.id, { ref: 2, color: "preto", size: 2, points: [1, 1], done: true }).result).toBe("ok");
  });

  it("serialize não grava heldBy nem estado de traço em andamento; fromData recusa dados corrompidos", () => {
    const board = new Board();
    const n = board.add({ x: 50, y: 60, color: "laranja", text: "oi" });
    board.hold(ANA, n.id!, 1000);
    board.stroke(ANA.id, { ref: 1, color: "verde", size: 2, points: [1, 2, 3, 4], done: false });

    const data = board.serialize();
    expect(JSON.stringify(data)).not.toContain("heldBy");
    const restored = Board.fromData(data);
    expect(restored).not.toBeNull();
    expect(restored!.snapshot()).toEqual({
      notes: [{ id: 1, rev: 1, x: 50, y: 60, color: "laranja", text: "oi", heldBy: null }],
      strokes: [{ id: 2, color: "verde", size: 2, points: [1, 2, 3, 4] }],
    });
    // Próximo id continua de onde parou.
    expect(restored!.add({ x: 0, y: 0, color: "amarelo", text: "" }).id).toBe(3);

    // Dados corrompidos devolvem null.
    expect(Board.fromData(null)).toBeNull();
    expect(Board.fromData({ nextId: 0, notes: [], strokes: [] })).toBeNull();
    expect(Board.fromData({ nextId: 2, notes: [{ id: 2, rev: 1, x: 0, y: 0, color: "amarelo", text: "" }], strokes: [] })).toBeNull();
    expect(
      Board.fromData({
        nextId: 5,
        notes: [
          { id: 1, rev: 1, x: 0, y: 0, color: "amarelo", text: "" },
          { id: 1, rev: 1, x: 0, y: 0, color: "rosa", text: "" },
        ],
        strokes: [],
      }),
    ).toBeNull();
    expect(
      Board.fromData({
        nextId: 5,
        notes: [],
        strokes: [{ id: 1, color: "preto", size: 2, points: [10, 20, 30] }],
      }),
    ).toBeNull();
  });

  it("cheio de caneta, a borracha ainda passa, e o que ela cobriu por inteiro dá lugar a traço novo", () => {
    const board = new Board();
    for (let i = 0; i < INK_STROKES_MAX; i++) board.stroke(ANA.id, { ref: i + 1, color: "preto", size: 2, points: [100, 100, 200, 100], done: true });
    const late = { color: "azul" as const, size: 2 as const, points: [800, 800, 900, 800], done: true };
    expect(board.stroke(BIA.id, { ref: 1, ...late }).result).toBe("full");

    const eraser = board.stroke(ANA.id, { ref: 900, color: "borracha", size: 2, points: [90, 100, 210, 100], done: true });
    expect(eraser.result).toBe("ok");
    const next = board.stroke(BIA.id, { ref: 2, ...late });
    expect(next).toMatchObject({ result: "ok", changed: true });
    expect(next.events).toHaveLength(INK_STROKES_MAX + 2);
    expect(next.events.at(-1)).toMatchObject({ type: "boardStrokePart", id: next.id, size: 2 });
    expect(board.snapshot().strokes).toEqual([{ id: next.id, color: "azul", size: 2, points: late.points }]);
  });
});
