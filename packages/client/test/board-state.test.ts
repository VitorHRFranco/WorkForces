import { describe, expect, it } from "vitest";
import { BOARD_CLIENT_RATE, BOARD_RESULT_TIMEOUT_MS, BoardState, type BoardClientMessage, type BoardNotice } from "../src/board/board-state";

function setup() {
  let now = 10_000;
  const sent: BoardClientMessage[] = [];
  const notices: BoardNotice[] = [];
  let closed = false;
  const state = new BoardState({
    me: () => ({ id: 1, name: "ana" }),
    send: (msg) => {
      sent.push(msg);
      return true;
    },
    now: () => now,
    onNotice: (n) => notices.push(n),
    onClosedByServer: () => {
      closed = true;
    },
  });
  const advance = (ms: number) => {
    now += ms;
    state.tick(now);
  };
  const openBoard = (board = 1, extra: Partial<{ secret: boolean; canClear: boolean; notes: BoardState["notes"]; strokes: BoardState["strokes"] }> = {}) => {
    state.open("reuniao");
    state.apply({
      type: "board",
      room: "reuniao",
      board,
      secret: extra.secret ?? false,
      canClear: extra.canClear ?? true,
      notes: extra.notes ?? [],
      strokes: extra.strokes ?? [],
    });
    sent.length = 0;
  };
  return { state, sent, notices, advance, openBoard, isClosed: () => closed, getNow: () => now };
}

describe("BoardState (#119)", () => {
  it("ação otimista de post-it liga ref ao id, coalescing na fila nunca passa de 20/s e desfazer cada ação funciona", () => {
    const { state, sent, notices, openBoard } = setup();
    openBoard(1);

    // 1) Criar post-it otimista e confirmar no servidor.
    const tempId = state.addNote(100, 120, "amarelo", "Ideia");
    expect(tempId).toBeLessThan(0);
    expect(state.notes).toHaveLength(1);
    const addMsg = sent[0]!;
    expect(addMsg).toMatchObject({ type: "boardNoteAdd", board: 1, x: 100, y: 120, color: "amarelo", text: "Ideia" });
    const addRef = (addMsg as { ref: number }).ref;

    // Servidor devolve boardResult ANTES do boardNote.
    state.apply({ type: "boardResult", ref: addRef, result: "ok", id: 10, rev: 1 });
    state.apply({
      type: "boardNote",
      note: { id: 10, rev: 1, x: 100, y: 120, color: "amarelo", text: "Ideia", heldBy: null },
    });
    expect(state.notes).toEqual([{ id: 10, rev: 1, x: 100, y: 120, color: "amarelo", text: "Ideia", heldBy: null }]);

    // 2) Mover post-it livre (com rev) + registrar undo -> depois apagar -> desfazer apagar (ganha id 15) -> desfazer mover -> desfazer criar.
    sent.length = 0;
    state.setNote(10, { x: 200, y: 220 }, { useRev: true, recordUndoPrev: { x: 100, y: 120, color: "amarelo", text: "Ideia" } });
    const moveRef = (sent[0] as { ref: number }).ref;
    state.apply({ type: "boardResult", ref: moveRef, result: "ok", id: 10, rev: 2 });
    state.apply({ type: "boardNote", note: { id: 10, rev: 2, x: 200, y: 220, color: "amarelo", text: "Ideia", heldBy: null } });

    sent.length = 0;
    state.removeNote(10);
    const remRef = (sent[0] as { ref: number }).ref;
    state.apply({ type: "boardResult", ref: remRef, result: "ok", id: 10 });
    state.apply({ type: "boardNoteGone", id: 10 });
    expect(state.notes).toEqual([]);

    // Undo #1 (desfaz remove): envia boardNoteAdd -> servidor devolve id 15, rev 1.
    sent.length = 0;
    expect(state.undoLast()).toBe(true);
    expect(sent[0]).toMatchObject({ type: "boardNoteAdd", board: 1, x: 200, y: 220, color: "amarelo", text: "Ideia" });
    const undoAddRef = (sent[0] as { ref: number }).ref;
    state.apply({ type: "boardResult", ref: undoAddRef, result: "ok", id: 15, rev: 1 });
    state.apply({ type: "boardNote", note: { id: 15, rev: 1, x: 200, y: 220, color: "amarelo", text: "Ideia", heldBy: null } });

    // Undo #2 (desfaz mover): aponta para id 15 com rev 1!
    sent.length = 0;
    expect(state.undoLast()).toBe(true);
    expect(sent[0]).toMatchObject({ type: "boardNoteSet", board: 1, id: 15, rev: 1, x: 100, y: 120 });
    const undoMoveRef = (sent[0] as { ref: number }).ref;
    state.apply({ type: "boardResult", ref: undoMoveRef, result: "ok", id: 15, rev: 2 });
    state.apply({ type: "boardNote", note: { id: 15, rev: 2, x: 100, y: 120, color: "amarelo", text: "Ideia", heldBy: null } });

    // Undo #3 (desfaz criar): aponta para id 15 com rev 2!
    sent.length = 0;
    expect(state.undoLast()).toBe(true);
    expect(sent[0]).toMatchObject({ type: "boardNoteRemove", board: 1, id: 15, rev: 2 });
    const undoDelRef = (sent[0] as { ref: number }).ref;
    state.apply({ type: "boardResult", ref: undoDelRef, result: "ok", id: 15 });
    state.apply({ type: "boardNoteGone", id: 15 });
    expect(state.notes).toEqual([]);
    expect(notices).toEqual([]);
  });

  it("desfazer quando outra pessoa já mudou avisa 'changed' e restaura", () => {
    const { state, sent, notices, openBoard } = setup();
    openBoard(1, {
      notes: [{ id: 5, rev: 1, x: 10, y: 10, color: "azul", text: "antes", heldBy: null }],
    });
    state.setNote(5, { color: "rosa" }, { useRev: true, recordUndoPrev: { x: 10, y: 10, color: "azul", text: "antes" } });
    const setRef = (sent[0] as { ref: number }).ref;
    state.apply({ type: "boardResult", ref: setRef, result: "ok", id: 5, rev: 2 });
    // Outra pessoa muda para rev 3.
    state.apply({ type: "boardNote", note: { id: 5, rev: 3, x: 10, y: 10, color: "verde", text: "outro", heldBy: null } });

    sent.length = 0;
    state.undoLast();
    const undoRef = (sent[0] as { ref: number }).ref;
    state.apply({ type: "boardResult", ref: undoRef, result: "changed", id: 5, rev: 3 });
    expect(notices).toEqual([{ kind: "changed" }]);
    expect(state.notes[0]).toMatchObject({ color: "verde", text: "outro" });
  });

  it("50 mudanças de uma vez nunca passam de 20 msg/s e saem todas ao drenar a fila", () => {
    const { state, sent, advance, openBoard } = setup();
    const strokes = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, color: "preto" as const, size: 2 as const, points: [i * 10, 10, i * 10, 50] }));
    openBoard(1, { strokes });
    advance(1_000);

    for (let i = 1; i <= 50; i++) state.removeStroke(i);
    expect(state.strokes).toEqual([]);
    // Primeira rajada: no máximo 20 mensagens enviadas!
    expect(sent).toHaveLength(BOARD_CLIENT_RATE);

    advance(1_000);
    expect(sent).toHaveLength(40);
    advance(1_000);
    expect(sent).toHaveLength(50);
    expect(state.queueLength).toBe(0);
  });

  it("ação otimista sem boardResult por 5 s pede o quadro de novo (boardOpen)", () => {
    const { state, sent, advance, openBoard } = setup();
    openBoard(1);

    state.addNote(50, 50, "verde", "sem resposta");
    expect(sent).toHaveLength(1);
    advance(BOARD_RESULT_TIMEOUT_MS - 1);
    expect(sent.filter((m) => m.type === "boardOpen")).toEqual([]);
    advance(1);
    expect(sent.filter((m) => m.type === "boardOpen")).toEqual([{ type: "boardOpen", room: "reuniao" }]);
  });

  it("próprio traço não duplica quando boardStrokePart volta; reconexão no meio de um traço e texto em edição respeita o número do quadro", () => {
    const { state, sent, openBoard } = setup();
    openBoard(1, {
      notes: [{ id: 7, rev: 1, x: 50, y: 50, color: "amarelo", text: "original", heldBy: null }],
    });

    // Desenha um traço em pedaços: boardResult + boardStrokePart não duplicam.
    state.beginStroke("azul", 10, 10);
    state.appendStrokePoint(40, 80);
    state.flushStrokeChunk(false);
    const sMsg = sent[0]!;
    expect(sMsg).toMatchObject({ type: "boardStroke", board: 1, color: "azul", done: false });
    const sRef = (sMsg as { ref: number }).ref;
    state.apply({ type: "boardResult", ref: sRef, result: "ok", id: 20 });
    state.apply({ type: "boardStrokePart", id: 20, color: "azul", size: 2, points: [10, 10, 40, 80] });
    state.appendStrokePoint(80, 20);
    state.endStroke();
    state.apply({ type: "boardResult", ref: sRef, result: "ok", id: 20 });
    state.apply({ type: "boardStrokePart", id: 20, color: "azul", size: 2, points: [80, 20] });
    expect(state.strokes).toEqual([{ id: 20, color: "azul", size: 2, points: [10, 10, 40, 80, 80, 20] }]);

    // Edita o post-it 7 e sofre reconexão no MESMO quadro (board = 1): texto em edição volta!
    state.startEditing(7);
    state.updateEditingDraft("rascunho salvo");
    sent.length = 0;
    state.onReconnect();
    expect(sent[0]).toEqual({ type: "boardOpen", room: "reuniao" });
    sent.length = 0;
    state.apply({
      type: "board",
      room: "reuniao",
      board: 1,
      secret: false,
      canClear: true,
      notes: [{ id: 7, rev: 1, x: 50, y: 50, color: "amarelo", text: "original", heldBy: null }],
      strokes: [{ id: 20, color: "azul", size: 2, points: [10, 10, 40, 40, 80, 80] }],
    });
    expect(state.editing?.text).toBe("rascunho salvo");
    expect(sent.some((m) => m.type === "boardNoteSet" && m.text === "rascunho salvo")).toBe(true);

    // Agora entra quadro reservado (board = 2): substitui tudo, zera undo e descarta rascunho!
    state.apply({ type: "board", room: "reuniao", board: 2, secret: true, canClear: true, notes: [], strokes: [] });
    expect(state.editing).toBeNull();
    expect(state.canUndo).toBe(false);
    expect(state.secret).toBe(true);

    // Escreve no reservado (board = 2) e a porta abre (board = 3): texto do reservado NUNCA é mandado ao quadro da sala!
    const secretTemp = state.addNote(10, 10, "rosa", "SEGREDO", { autoEdit: true })!;
    state.apply({ type: "boardResult", ref: (sent.at(-1) as { ref: number }).ref, result: "ok", id: 1, rev: 1 });
    expect(secretTemp).toBeLessThan(0);
    state.updateEditingDraft("SEGREDO-EM-EDICAO");
    sent.length = 0;
    state.apply({
      type: "board",
      room: "reuniao",
      board: 3,
      secret: false,
      canClear: true,
      notes: [{ id: 7, rev: 2, x: 50, y: 50, color: "amarelo", text: "da sala", heldBy: null }],
      strokes: [],
    });
    expect(state.editing).toBeNull();
    expect(sent).toEqual([]);
  });

  it("post-it recém-criado e deixado vazio é apagado ao sair dele", () => {
    const { state, sent, openBoard } = setup();
    openBoard(1);
    state.addNote(200, 200, "amarelo", "", { autoEdit: true });
    const addRef = (sent[0] as { ref: number }).ref;
    state.apply({ type: "boardResult", ref: addRef, result: "ok", id: 1, rev: 1 });
    state.apply({ type: "boardNote", note: { id: 1, rev: 1, x: 200, y: 200, color: "amarelo", text: "", heldBy: { id: 1, name: "ana" } } });

    sent.length = 0;
    state.finishEditing();
    expect(state.notes).toEqual([]);
    expect(sent.some((m) => m.type === "boardNoteRemove" && m.id === 1)).toBe(true);
    expect(state.canUndo).toBe(false);
  });

  it("mantém chave estável e rascunho quando boardNote sem hold chega logo após addNote", () => {
    const { state, sent, openBoard } = setup();
    openBoard(1);
    const tempId = state.addNote(200, 200, "amarelo", "", { autoEdit: true })!;
    const keyBefore = state.noteKey(tempId);
    state.updateEditingDraft("ideia");
    const addRef = (sent[0] as { ref: number }).ref;

    // Servidor confirma addNote (id=5) e repassa boardNote com heldBy: null antes de boardNoteHold voltar.
    state.apply({ type: "boardResult", ref: addRef, result: "ok", id: 5, rev: 1 });
    state.apply({ type: "boardNote", note: { id: 5, rev: 1, x: 200, y: 200, color: "amarelo", text: "", heldBy: null } });

    expect(state.noteKey(5)).toBe(keyBefore);
    expect(state.editing?.noteId).toBe(5);
    expect(state.editing?.text).toBe("ideia");
    expect(state.notes[0]?.text).toBe("ideia");
    expect(state.notes[0]?.heldBy?.id).toBe(1);
  });

  it("eco atrasado durante arrasto não puxa post-it para trás e desfazer usa o rev final do servidor", () => {
    const { state, sent, openBoard } = setup();
    openBoard(1, { notes: [{ id: 3, rev: 1, x: 100, y: 100, color: "azul", text: "nota", heldBy: null }] });

    state.holdNote(3);
    const prev = { x: 100, y: 100, color: "azul" as const, text: "nota" };
    state.setNote(3, { x: 200, y: 150 }, { useRev: false });
    const setRef1 = (sent.at(-1) as { ref: number }).ref;
    state.setNote(3, { x: 400, y: 250 }, { useRev: false });
    const setRef2 = (sent.at(-1) as { ref: number }).ref;

    // Eco do primeiro passo chega com o segundo passo ainda em voo: posição fica em (400, 250).
    state.apply({ type: "boardResult", ref: setRef1, result: "ok", id: 3, rev: 2 });
    state.apply({ type: "boardNote", note: { id: 3, rev: 2, x: 200, y: 150, color: "azul", text: "nota", heldBy: { id: 1, name: "ana" } } });
    expect(state.notes[0]?.x).toBe(400);
    expect(state.notes[0]?.y).toBe(250);

    // Arrasto termina e registra na pilha antes mesmo do segundo boardResult voltar.
    state.recordNoteMoveUndo(3, prev);
    state.dropNote(3);
    state.apply({ type: "boardResult", ref: setRef2, result: "ok", id: 3, rev: 3 });

    sent.length = 0;
    expect(state.undoLast()).toBe(true);
    const undoMsg = sent.find((m) => m.type === "boardNoteSet");
    expect(undoMsg).toMatchObject({ type: "boardNoteSet", id: 3, rev: 3, x: 100, y: 100 });
  });

  const note = (extra: Partial<BoardState["notes"][number]> = {}) => ({ id: 3, rev: 1, x: 100, y: 100, color: "azul" as const, text: "nota", heldBy: null, ...extra });
  const refOf = (message: BoardClientMessage | undefined) => (message as { ref: number }).ref;
  const step = (state: BoardState, dx: number) => {
    const { x, y, color, text } = state.notes[0]!;
    state.setNote(3, { x: x + dx }, { useRev: true, recordUndoPrev: { x, y, color, text } });
  };

  it("setas repetidas depressa esperam a resposta anterior, juntam-se e vão com o rev certo", () => {
    const { state, sent, notices, openBoard } = setup();
    openBoard(1, { notes: [note()] });
    step(state, 20);
    step(state, 20);
    step(state, 20);
    expect(sent).toHaveLength(1);
    state.apply({ type: "boardResult", ref: refOf(sent[0]), result: "ok", id: 3, rev: 2 });
    state.apply({ type: "boardNote", note: note({ rev: 2, x: 120 }) });
    expect(state.notes[0]?.x).toBe(160);
    expect(sent[1]).toMatchObject({ type: "boardNoteSet", id: 3, rev: 2, x: 160 });
    state.apply({ type: "boardResult", ref: refOf(sent[1]), result: "ok", id: 3, rev: 3 });

    // Ctrl+Z repetido, sem esperar resposta: cada um sai com o rev deixado pelo anterior.
    state.undoLast();
    state.undoLast();
    state.undoLast();
    expect(sent[2]).toMatchObject({ rev: 3, x: 140 });
    expect(sent).toHaveLength(3);
    state.apply({ type: "boardResult", ref: refOf(sent[2]), result: "ok", id: 3, rev: 4 });
    expect(sent[3]).toMatchObject({ rev: 4, x: 120 });
    state.apply({ type: "boardResult", ref: refOf(sent[3]), result: "ok", id: 3, rev: 5 });
    expect(sent[4]).toMatchObject({ rev: 5, x: 100 });
    state.apply({ type: "boardResult", ref: refOf(sent[4]), result: "ok", id: 3, rev: 6 });
    expect(state.notes[0]?.x).toBe(100);
    expect(notices).toEqual([]);
  });

  it("apagar logo depois de mexer espera o rev novo, e o eco da mudança não traz o post-it de volta", () => {
    const { state, sent, notices, openBoard } = setup();
    openBoard(1, { notes: [note()] });
    step(state, 20);
    state.removeNote(3);
    expect(sent).toHaveLength(1);
    state.apply({ type: "boardResult", ref: refOf(sent[0]), result: "ok", id: 3, rev: 2 });
    state.apply({ type: "boardNote", note: note({ rev: 2, x: 120 }) });
    expect(state.notes).toEqual([]);
    expect(sent[1]).toMatchObject({ type: "boardNoteRemove", id: 3, rev: 2 });
    state.apply({ type: "boardResult", ref: refOf(sent[1]), result: "ok", id: 3 });
    expect(notices).toEqual([]);
  });

  it("apagar recusado porque outra pessoa mudou traz o post-it de volta como ela deixou, sem passo para desfazer", () => {
    const { state, sent, notices, openBoard } = setup();
    openBoard(1, { notes: [note()] });
    state.removeNote(3);
    state.apply({ type: "boardNote", note: note({ rev: 2, text: "da bia" }) });
    state.apply({ type: "boardResult", ref: refOf(sent[0]), result: "changed", id: 3, rev: 2 });
    expect(state.notes).toEqual([note({ rev: 2, text: "da bia" })]);
    expect(state.canUndo).toBe(false);
    expect(notices).toEqual([{ kind: "changed" }]);
  });

  it("parado num post-it aberto não manda nada (o servidor solta em 60 s); voltar a escrever segura de novo", () => {
    const { state, sent, openBoard } = setup();
    openBoard(1, { notes: [note()] });
    state.startEditing(3);
    sent.length = 0;
    state.flushEditingText();
    state.flushEditingText();
    expect(sent).toEqual([]);

    state.apply({ type: "boardNote", note: note() });
    state.updateEditingDraft("nota nova");
    state.flushEditingText();
    expect(sent.map((message) => message.type)).toEqual(["boardNoteHold", "boardNoteSet"]);
    expect(sent[1]).toMatchObject({ text: "nota nova" });
    sent.length = 0;
    state.flushEditingText();
    expect(sent).toEqual([]);
  });

  it("se outra pessoa mudou entre dois passos meus, desfazer o segundo vale e o primeiro não atropela o dela", () => {
    const { state, sent, openBoard } = setup();
    openBoard(1, { notes: [note()] });
    step(state, 20);
    state.apply({ type: "boardResult", ref: refOf(sent[0]), result: "ok", id: 3, rev: 2 });
    state.apply({ type: "boardNote", note: note({ rev: 3, x: 120, text: "da bia" }) });
    step(state, 20);
    state.apply({ type: "boardResult", ref: refOf(sent[1]), result: "ok", id: 3, rev: 4 });
    state.undoLast();
    state.apply({ type: "boardResult", ref: refOf(sent[2]), result: "ok", id: 3, rev: 5 });
    expect(state.notes[0]).toMatchObject({ x: 120, text: "da bia" });
    expect(state.canUndo).toBe(false);
  });

  it("desfazer um apagar e o passo de antes, em seguida, usa o post-it novo", () => {
    const { state, sent, notices, openBoard } = setup();
    openBoard(1, { notes: [note()] });
    step(state, 20);
    state.apply({ type: "boardResult", ref: refOf(sent[0]), result: "ok", id: 3, rev: 2 });
    state.removeNote(3);
    state.apply({ type: "boardResult", ref: refOf(sent[1]), result: "ok", id: 3 });
    state.undoLast();
    state.undoLast();
    state.apply({ type: "boardResult", ref: refOf(sent[2]), result: "ok", id: 9, rev: 1 });
    expect(sent[3]).toMatchObject({ type: "boardNoteSet", id: 9, rev: 1, x: 100 });
    expect(notices).toEqual([]);
  });

  it("reconectar a um servidor reiniciado com o mesmo número não leva o rascunho do reservado para o quadro da sala", () => {
    const { state, sent, openBoard } = setup();
    openBoard(1, { secret: true, notes: [note()] });
    state.startEditing(3);
    state.updateEditingDraft("SEGREDO");
    state.onReconnect();
    sent.length = 0;
    state.apply({ type: "board", room: "reuniao", board: 1, secret: false, canClear: true, notes: [note()], strokes: [] });
    expect(state.editing).toBeNull();
    expect(sent).toEqual([]);
  });

  it("quadro cheio no meio de um traço para o traço e pede o quadro de novo", () => {
    const { state, sent, notices, openBoard } = setup();
    openBoard(1);
    state.beginStroke("azul", 10, 10);
    state.flushStrokeChunk(false);
    state.apply({ type: "boardResult", ref: refOf(sent[0]), result: "ok", id: 4 });
    state.appendStrokePoint(300, 300);
    state.flushStrokeChunk(false);
    state.apply({ type: "boardResult", ref: refOf(sent[1]), result: "full", id: 4 });
    expect(state.liveStroke).toBeNull();
    expect(sent.at(-1)).toEqual({ type: "boardOpen", room: "reuniao" });
    expect(notices).toEqual([{ kind: "full" }]);
  });

  it("fechar logo depois de arrastar ainda manda a posição final", () => {
    const { state, sent, openBoard, advance } = setup();
    openBoard(1, { notes: [note()] });
    advance(1_000);
    state.holdNote(3);
    for (let i = 1; i <= 40; i++) state.setNote(3, { x: 100 + i * 10 }, { useRev: false });
    state.dropNote(3);
    expect(sent).toHaveLength(BOARD_CLIENT_RATE);
    state.close();
    expect(sent.at(-1)).toEqual({ type: "boardClose" });
    expect(sent.filter((message) => message.type === "boardNoteSet").at(-1)).toMatchObject({ x: 500 });
  });

  it("a borracha vai como traço com tamanho, desfazer a tira, e passar no vazio não deixa nada", () => {
    const { state, sent, openBoard } = setup();
    const line = { id: 5, color: "preto" as const, size: 2 as const, points: [100, 100, 300, 100] };
    openBoard(1);
    expect(state.beginStroke("borracha", 10, 10, 3)).toBe(false);

    openBoard(1, { strokes: [line] });
    state.beginStroke("borracha", 200, 50, 3);
    state.appendStrokePoint(200, 150);
    state.endStroke();
    expect(sent[0]).toMatchObject({ type: "boardStroke", color: "borracha", size: 3, points: [200, 50, 200, 150], done: true });
    state.apply({ type: "boardResult", ref: refOf(sent[0]), result: "ok", id: 6 });
    expect(state.strokes.map((stroke) => stroke.id)).toEqual([5, 6]);
    state.undoLast();
    expect(state.strokes).toEqual([line]);
    expect(sent.at(-1)).toMatchObject({ type: "boardErase", id: 6 });

    state.beginStroke("borracha", 800, 800, 1);
    state.endStroke();
    expect(state.strokes).toEqual([line]);
    expect(state.canUndo).toBe(false);
  });

  it("os traços ficam na ordem do servidor, mesmo se o de outra pessoa chega antes da resposta ao meu", () => {
    const { state, sent, openBoard } = setup();
    openBoard(1);
    state.beginStroke("azul", 10, 10);
    state.endStroke();
    state.apply({ type: "boardStrokePart", id: 9, color: "verde", size: 1, points: [1, 1, 2, 2] });
    state.apply({ type: "boardResult", ref: refOf(sent[0]), result: "ok", id: 8 });
    state.apply({ type: "boardStrokePart", id: 7, color: "preto", size: 1, points: [1, 1, 2, 2] });
    expect(state.strokes.map((stroke) => stroke.id)).toEqual([7, 8, 9]);
  });

  it("avisa quem limpou o quadro, menos para a própria pessoa", () => {
    const { state, notices, openBoard } = setup();
    openBoard(1);
    const cleared = { type: "board" as const, room: "reuniao", secret: false, canClear: true, notes: [], strokes: [] };
    state.apply({ ...cleared, board: 2, clearedBy: { id: 1, name: "ana" } });
    expect(notices).toEqual([]);
    state.apply({ ...cleared, board: 3, clearedBy: { id: 2, name: "bia" } });
    expect(notices).toEqual([{ kind: "cleared", name: "bia" }]);
  });
});
