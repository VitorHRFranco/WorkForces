import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb } from "../src/db.js";
import { BOARD_SAVE_DEBOUNCE_MS, BOARD_SAVE_MAX_WAIT_MS, Boards, canClearBoard } from "../src/realtime/boards.js";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDbFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "wf-boards-"));
  tempDirs.push(dir);
  return join(dir, "office.db");
}

describe("Boards (#119)", () => {
  it("volta igual depois de reabrir o banco, sem post-it preso nem traço em andamento", () => {
    const file = tempDbFile();
    const logs: string[] = [];
    let now = 1_000_000;

    const db1 = openDb(file);
    const boards1 = new Boards(db1, () => now, (m) => logs.push(m));
    const room = boards1.of("reuniao");
    const n = room.add({ x: 120, y: 240, color: "rosa", text: "Lembrete\nimportante" });
    room.hold({ id: 1, name: "ana" }, n.id!, now);
    room.stroke(1, { ref: 1, color: "azul", size: 2, points: [10, 20, 30, 40], done: false });
    boards1.markDirty("reuniao");
    boards1.flush();
    db1.close();

    const db2 = openDb(file);
    const boards2 = new Boards(db2, () => now, (m) => logs.push(m));
    const restored = boards2.of("reuniao");
    expect(restored.snapshot()).toEqual({
      notes: [{ id: 1, rev: 1, x: 120, y: 240, color: "rosa", text: "Lembrete\nimportante", heldBy: null }],
      strokes: [{ id: 2, color: "azul", size: 2, points: [10, 20, 30, 40] }],
    });
    // Próximo id continua após o maior já usado.
    expect(restored.add({ x: 0, y: 0, color: "amarelo", text: "" }).id).toBe(3);
    expect(logs).toEqual([]);
    db2.close();
  });

  it("grava 2 s depois da última mudança, mas nunca adia mais de 10 s com atividade contínua", () => {
    const db = openDb(":memory:");
    let now = 10_000;
    const boards = new Boards(db, () => now, () => {});
    const readRow = () => db.prepare("select data, updated_at from boards where room = 'reuniao'").get() as { data: string; updated_at: number } | undefined;

    // Mudança em t=10_000; antes de 2s ainda não gravou.
    boards.of("reuniao").add({ x: 10, y: 10, color: "amarelo", text: "1" });
    boards.markDirty("reuniao");
    now += BOARD_SAVE_DEBOUNCE_MS - 1;
    boards.flushDue(now);
    expect(readRow()).toBeUndefined();

    // Em 2s após a última mudança, grava.
    now += 1;
    boards.flushDue(now);
    expect(JSON.parse(readRow()!.data).notes).toHaveLength(1);

    // Mudanças contínuas a cada 1s: debounce vai sendo adiado, mas ao completar 10s grava mesmo assim.
    const start = now;
    for (let step = 1; step <= 9; step++) {
      now = start + step * 1000;
      boards.of("reuniao").add({ x: step * 10, y: 10, color: "amarelo", text: String(step) });
      boards.markDirty("reuniao");
      boards.flushDue(now);
      expect(JSON.parse(readRow()!.data).notes).toHaveLength(1);
    }
    // 10s desde a primeira mudança pendente (start + 1000 -> start + 11000): grava na hora!
    now = start + 1000 + BOARD_SAVE_MAX_WAIT_MS;
    boards.of("reuniao").add({ x: 100, y: 10, color: "amarelo", text: "10" });
    boards.markDirty("reuniao");
    boards.flushDue(now);
    expect(JSON.parse(readRow()!.data).notes).toHaveLength(11);

    boards.flush();
    db.close();
  });

  it("quadro reservado: nunca chega ao banco, dá número novo ao carregar/começar/acabar/limpar e devolve o da sala intacto", () => {
    const db = openDb(":memory:");
    let now = 1000;
    const boards = new Boards(db, () => now, () => {});

    // Quadro da sala carrega com número próprio.
    const roomBoard = boards.of("reuniao");
    const firstId = roomBoard.id;
    expect(firstId).toBeGreaterThanOrEqual(1);
    const n = roomBoard.add({ x: 10, y: 10, color: "amarelo", text: "da sala" });
    roomBoard.hold({ id: 1, name: "ana" }, n.id!, now);
    roomBoard.stroke(1, { ref: 5, color: "preto", size: 2, points: [10, 10], done: false });
    boards.markDirty("reuniao");

    // Porta fecha antes dos 2 s: permanente é gravado, reservado começa em branco com número novo.
    boards.startSecret("reuniao");
    const secretId = boards.of("reuniao").id;
    expect(boards.isSecret("reuniao")).toBe(true);
    expect(secretId).toBeGreaterThan(firstId);
    expect(boards.of("reuniao").snapshot()).toEqual({ notes: [], strokes: [] });

    // Escreve no reservado e tenta gravar: nada do reservado vai ao banco.
    boards.of("reuniao").add({ x: 50, y: 50, color: "rosa", text: "SEGREDO-CONFIDENCIAL" });
    boards.of("reuniao").stroke(2, { ref: 8, color: "vermelho", size: 2, points: [50, 50], done: false });
    boards.markDirty("reuniao");
    boards.flush();
    const rowDuring = db.prepare("select data from boards where room = 'reuniao'").get() as { data: string };
    expect(rowDuring.data).not.toContain("SEGREDO-CONFIDENCIAL");
    expect(rowDuring.data).toContain("da sala");

    // Porta abre / reunião acaba: volta o da sala intacto (com hold solto) e com um número NOVO (nem firstId nem secretId).
    expect(boards.endSecret("reuniao")).toBe(true);
    expect(boards.endSecret("reuniao")).toBe(false);
    expect(boards.isSecret("reuniao")).toBe(false);
    const afterSecretId = boards.of("reuniao").id;
    expect(afterSecretId).toBeGreaterThan(secretId);
    expect(boards.of("reuniao").snapshot()).toEqual({
      notes: [{ id: 1, rev: 1, x: 10, y: 10, color: "amarelo", text: "da sala", heldBy: null }],
      strokes: [{ id: 2, color: "preto", size: 2, points: [10, 10] }],
    });

    // Limpar também gera um número novo.
    expect(boards.clear("reuniao")).toBe(true);
    expect(boards.of("reuniao").id).toBeGreaterThan(afterSecretId);
    expect(boards.of("reuniao").snapshot()).toEqual({ notes: [], strokes: [] });

    db.close();
  });

  it("dado estragado no banco vira quadro em branco com aviso no log, sem o conteúdo no log", () => {
    const db = openDb(":memory:");
    const logs: string[] = [];
    const secretPayload = '{"broken": "NAO-VAZAR-ESTE-CONTEUDO"}';
    db.prepare("insert into boards (room, data, updated_at) values ('reuniao', ?, 1)").run(secretPayload);
    db.prepare("insert into boards (room, data, updated_at) values ('outra', '{nao-eh-json-SEGREDO', 1)").run();

    const boards = new Boards(db, () => 1000, (m) => logs.push(m));
    expect(boards.of("reuniao").snapshot()).toEqual({ notes: [], strokes: [] });
    expect(boards.of("outra").snapshot()).toEqual({ notes: [], strokes: [] });
    expect(logs).toHaveLength(2);
    expect(logs.join("\n")).not.toContain("NAO-VAZAR-ESTE-CONTEUDO");
    expect(logs.join("\n")).not.toContain("nao-eh-json-SEGREDO");
    db.close();
  });

  it("canClearBoard segue a decisão 7: sem reunião qualquer pessoa; numa reunião, só quem conduz e admins", () => {
    expect(canClearBoard(null, 1, false)).toBe(true);
    expect(canClearBoard(null, 2, true)).toBe(true);
    expect(canClearBoard(1, 1, false)).toBe(true);
    expect(canClearBoard(1, 2, false)).toBe(false);
    expect(canClearBoard(1, 2, true)).toBe(true);
  });

  it("falha ao gravar tenta de novo na próxima vez, mas só loga uma vez por sequência de falhas", () => {
    const db = openDb(":memory:");
    const logs: string[] = [];
    let now = 10_000;
    const boards = new Boards(db, () => now, (m) => logs.push(m));

    // Cria trigger que força falha ao gravar na tabela boards.
    db.exec("create trigger fail_boards before insert on boards begin select raise(abort, 'disco cheio'); end;");
    boards.of("reuniao").add({ x: 10, y: 10, color: "amarelo", text: "tenta" });
    boards.markDirty("reuniao");

    // Três tentativas seguidas falhando -> só 1 linha no log, e continua pendente.
    now += BOARD_SAVE_DEBOUNCE_MS;
    boards.flushDue(now);
    now += 1000;
    boards.flushDue(now);
    now += 1000;
    boards.flushDue(now);
    expect(logs).toHaveLength(1);
    expect(db.prepare("select data from boards where room = 'reuniao'").get()).toBeUndefined();

    // Remove o bloqueio -> próxima chamada grava com sucesso.
    db.exec("drop trigger fail_boards;");
    now += 1000;
    boards.flushDue(now);
    expect((db.prepare("select data from boards where room = 'reuniao'").get() as { data: string }).data).toContain("tenta");

    // Nova sequência de falhas depois do sucesso volta a logar uma única vez.
    db.exec("create trigger fail_boards_update before update on boards begin select raise(abort, 'somente leitura'); end;");
    boards.of("reuniao").add({ x: 20, y: 20, color: "azul", text: "segunda" });
    boards.markDirty("reuniao");
    now += BOARD_SAVE_DEBOUNCE_MS;
    boards.flushDue(now);
    now += 1000;
    boards.flushDue(now);
    expect(logs).toHaveLength(2);

    db.exec("drop trigger fail_boards_update;");
    boards.flush();
    expect((db.prepare("select data from boards where room = 'reuniao'").get() as { data: string }).data).toContain("segunda");
    db.close();
  });
});

