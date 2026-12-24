import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BOARD_SIZE,
  CLOSE_CODES,
  FEATURE_BOARD,
  HOLD_IDLE_MS,
  HOST_AWAY_MS,
  NOTE_SIZE,
  type BoardNote,
  type BoardStroke,
} from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { clientSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { REPO_MAP, createUser } from "./helpers/setup.js";

const ROOM = "reuniao";
const INSIDE = { x: 900, y: 260, dir: "down", moving: false } as const;
const OUTSIDE = { x: 992, y: 400, dir: "down", moving: false } as const;
const BASE = 1_800_000_000_000;

const servers: LiveServer[] = [];
const tempDirs: string[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const of = (socket: TestSocket, type: string) => socket.messages.filter((m) => m.type === type);
const boardMessages = (socket: TestSocket) =>
  socket.messages.filter((m) => typeof m.type === "string" && m.type.startsWith("board"));

async function next(socket: TestSocket, type: string, act: () => void) {
  const before = of(socket, type).length;
  act();
  await socket.waitFor(() => of(socket, type).length > before, type);
  return of(socket, type).at(-1)!;
}

const settle = (socket: TestSocket) => next(socket, "chat", () => socket.send({ type: "chat", text: "ok" }));

async function office(options: { dbFile?: string; clock?: { now: number }; admins?: string[]; mapFile?: string } = {}) {
  const clock = options.clock ?? { now: BASE };
  const server = await startLiveServer({
    dbFile: options.dbFile,
    now: () => clock.now,
    typingSweepMs: 20,
    config: {
      ...(options.admins ? { admins: new Set(options.admins) } : {}),
      ...(options.mapFile ? { mapFile: options.mapFile } : {}),
    },
  });
  servers.push(server);
  const join = async (name: string) => {
    const existing = server.accounts.users.byNameIncludingDisabled(name);
    const user = existing ?? (await createUser(server.accounts, name));
    const sessionId = server.accounts.sessions.create(user.id);
    const enter = async () => {
      const socket = clientSocket(server, sessionId);
      await socket.waitFor((m) => m.type === "welcome", "welcome");
      return socket;
    };
    return { id: user.id, enter, socket: await enter() };
  };
  return { clock, server, join };
}

describe("quadro branco no servidor em tempo real (#119)", () => {
  it("anuncia FEATURE_BOARD; só quem está na sala abre; desenhar/post-its vão só a quem abriu; boardResult chega antes do repasse", async () => {
    const { join } = await office();
    const ana = await join("ana");
    const bia = await join("bia");
    const caio = await join("caio"); // fora da sala
    const davi = await join("davi"); // dentro da sala, mas nunca abre (como um app antigo)

    expect(ana.socket.messages[0]!.features).toContain(FEATURE_BOARD);

    // caio, fora da sala, não consegue abrir nem mexer.
    caio.socket.send({ type: "boardOpen", room: ROOM });
    caio.socket.send({ type: "boardNoteAdd", ref: 1, x: 10, y: 10, color: "amarelo", text: "fora" });
    await settle(caio.socket);
    expect(boardMessages(caio.socket)).toEqual([]);

    // ana, bia e davi entram na sala; só ana e bia abrem o quadro.
    for (const p of [ana, bia, davi]) await next(p.socket, "roomHistory", () => p.socket.send({ type: "move", ...INSIDE }));
    const anaOpen = await next(ana.socket, "board", () => ana.socket.send({ type: "boardOpen", room: ROOM }));
    const biaOpen = await next(bia.socket, "board", () => bia.socket.send({ type: "boardOpen", room: ROOM }));
    expect(anaOpen).toEqual({ type: "board", room: ROOM, secret: false, canClear: true, notes: [], strokes: [] });
    expect(biaOpen).toEqual(anaOpen);

    // Ana cria um post-it fora dos limites: servidor corrige e envia boardResult ANTES do boardNote.
    const anaIdxBefore = ana.socket.messages.length;
    await next(bia.socket, "boardNote", () =>
      ana.socket.send({ type: "boardNoteAdd", ref: 10, x: -20, y: 9999, color: "amarelo", text: "Linha 1\nLinha 2" }),
    );
    await settle(ana.socket);
    const anaAfter = ana.socket.messages.slice(anaIdxBefore);
    const resIdx = anaAfter.findIndex((m) => m.type === "boardResult" && m.ref === 10);
    const noteIdx = anaAfter.findIndex((m) => m.type === "boardNote");
    expect(resIdx).toBeGreaterThanOrEqual(0);
    expect(noteIdx).toBeGreaterThan(resIdx);
    const addResult = anaAfter[resIdx]!;
    expect(addResult).toEqual({ type: "boardResult", ref: 10, result: "ok", id: 1, rev: 1 });
    expect(anaAfter[noteIdx]).toEqual({
      type: "boardNote",
      note: {
        id: 1,
        rev: 1,
        x: 0,
        y: BOARD_SIZE.height - NOTE_SIZE,
        color: "amarelo",
        text: "Linha 1\nLinha 2",
        heldBy: null,
      },
    });

    // Ana desenha em dois pedaços e bia vê os pedaços ao vivo.
    const part1 = await next(bia.socket, "boardStrokePart", () =>
      ana.socket.send({ type: "boardStroke", ref: 11, color: "azul", points: [10, 10, 20, 20], done: false }),
    );
    expect(part1).toEqual({ type: "boardStrokePart", id: 2, color: "azul", points: [10, 10, 20, 20] });
    const part2 = await next(bia.socket, "boardStrokePart", () =>
      ana.socket.send({ type: "boardStroke", ref: 11, color: "azul", points: [30, 30], done: true }),
    );
    expect(part2).toEqual({ type: "boardStrokePart", id: 2, color: "azul", points: [30, 30] });

    // Apagar item inexistente responde boardResult "changed" ao ref.
    const gone = await next(bia.socket, "boardResult", () => bia.socket.send({ type: "boardErase", ref: 99, id: 999 }));
    expect(gone).toEqual({ type: "boardResult", ref: 99, result: "changed" });

    // caio (fora) e davi (na sala mas sem abrir) não receberam nenhuma mensagem do quadro.
    await settle(caio.socket);
    await settle(davi.socket);
    expect(boardMessages(caio.socket)).toEqual([]);
    expect(boardMessages(davi.socket)).toEqual([]);
  });

  it("post-it preso, sair da sala fecha e bloqueia mensagens seguintes, cair solta post-it e mantém traço, e tempo solta após HOLD_IDLE_MS", async () => {
    const { clock, join } = await office();
    const ana = await join("ana");
    const bia = await join("bia");
    for (const p of [ana, bia]) {
      await next(p.socket, "roomHistory", () => p.socket.send({ type: "move", ...INSIDE }));
      await next(p.socket, "board", () => p.socket.send({ type: "boardOpen", room: ROOM }));
    }

    await next(bia.socket, "boardNote", () =>
      ana.socket.send({ type: "boardNoteAdd", ref: 1, x: 50, y: 50, color: "rosa", text: "inicial" }),
    );
    // Ana segura o post-it 1.
    const held = await next(bia.socket, "boardNote", () => ana.socket.send({ type: "boardNoteHold", id: 1 }));
    expect((held.note as BoardNote).heldBy).toEqual({ id: ana.id, name: "ana" });

    // Bia tenta mexer -> "held".
    const blocked = await next(bia.socket, "boardResult", () =>
      bia.socket.send({ type: "boardNoteSet", ref: 2, id: 1, rev: 1, text: "bia" }),
    );
    expect(blocked).toEqual({ type: "boardResult", ref: 2, result: "held", id: 1, rev: 1 });

    // Ana sai da sala: recebe boardClosed, bia vê o post-it solto, e uma mensagem na fila de ana é ignorada.
    const released = await next(bia.socket, "boardNote", () => {
      ana.socket.send({ type: "move", ...OUTSIDE });
      ana.socket.send({ type: "boardNoteAdd", ref: 3, x: 10, y: 10, color: "verde", text: "na-fila" });
    });
    expect((released.note as BoardNote).heldBy).toBeNull();
    await ana.socket.waitFor((m) => m.type === "boardClosed", "boardClosed ao sair");
    await settle(bia.socket);
    expect(of(ana.socket, "boardResult").find((m) => m.ref === 3)).toBeUndefined();

    // Bia segura o post-it 1 e fica parada por HOLD_IDLE_MS -> solta sozinho.
    await next(bia.socket, "boardNote", () => bia.socket.send({ type: "boardNoteHold", id: 1 }));
    const autoReleased = await next(bia.socket, "boardNote", () => {
      clock.now += HOLD_IDLE_MS;
    });
    expect((autoReleased.note as BoardNote).heldBy).toBeNull();

    // Ana volta, abre o quadro, segura o post-it, começa um traço e fecha com boardClose:
    // solta post-it, mantém traço e para de receber atualizações do quadro.
    await next(ana.socket, "roomHistory", () => ana.socket.send({ type: "move", ...INSIDE }));
    await next(ana.socket, "board", () => ana.socket.send({ type: "boardOpen", room: ROOM }));
    await next(bia.socket, "boardNote", () => ana.socket.send({ type: "boardNoteHold", id: 1 }));
    await next(bia.socket, "boardStrokePart", () =>
      ana.socket.send({ type: "boardStroke", ref: 4, color: "vermelho", points: [10, 10, 20, 20], done: false }),
    );
    const dropOnClose = await next(bia.socket, "boardNote", () => ana.socket.send({ type: "boardClose" }));
    expect((dropOnClose.note as BoardNote).heldBy).toBeNull();
    const anaBoardCount = boardMessages(ana.socket).length;

    // Bia move o post-it livre usando rev (setas / desfazer), apaga e recria com boardNoteAdd; ana (fechou) não recebe nada.
    const movedFree = await next(bia.socket, "boardResult", () =>
      bia.socket.send({ type: "boardNoteSet", ref: 5, id: 1, rev: 1, x: 75, y: 80 }),
    );
    expect(movedFree).toEqual({ type: "boardResult", ref: 5, result: "ok", id: 1, rev: 2 });
    const removed = await next(bia.socket, "boardResult", () =>
      bia.socket.send({ type: "boardNoteRemove", ref: 6, id: 1, rev: 2 }),
    );
    expect(removed).toEqual({ type: "boardResult", ref: 6, result: "ok", id: 1 });
    const readded = await next(bia.socket, "boardResult", () =>
      bia.socket.send({ type: "boardNoteAdd", ref: 7, x: 75, y: 80, color: "rosa", text: "inicial" }),
    );
    expect(readded).toEqual({ type: "boardResult", ref: 7, result: "ok", id: 3, rev: 1 });
    await settle(ana.socket);
    expect(boardMessages(ana.socket).length).toBe(anaBoardCount);

    // Ana reabre, segura post-it 3, começa outro traço e cai (fecha o socket): solta e mantém o traço.
    await next(ana.socket, "board", () => ana.socket.send({ type: "boardOpen", room: ROOM }));
    await next(bia.socket, "boardNote", () => ana.socket.send({ type: "boardNoteHold", id: 3 }));
    await next(bia.socket, "boardStrokePart", () =>
      ana.socket.send({ type: "boardStroke", ref: 8, color: "verde", points: [30, 30, 40, 40], done: false }),
    );
    const dropOnDisconnect = await next(bia.socket, "boardNote", () => ana.socket.ws.close());
    expect((dropOnDisconnect.note as BoardNote).heldBy).toBeNull();
    const ana2 = await ana.enter();
    await ana2.waitFor((m) => m.type === "roomHistory", "ana volta à sala");
    const snap = await next(ana2, "board", () => ana2.send({ type: "boardOpen", room: ROOM }));
    expect(snap.strokes).toEqual([
      { id: 2, color: "vermelho", points: [10, 10, 20, 20] },
      { id: 4, color: "verde", points: [30, 30, 40, 40] },
    ]);
  });

  it("porta fechada cria quadro reservado em branco; condução passar de mão NÃO apaga o reservado; abrir/encerrar/esvaziar restauram o da sala sem vazar ao banco", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wf-board-secret-"));
    tempDirs.push(dir);
    const dbFile = join(dir, "office.db");
    const clock = { now: BASE };
    const { server, join: enterUser } = await office({ dbFile, clock });
    const ana = await enterUser("ana");
    const bia = await enterUser("bia");
    const caio = await enterUser("caio");

    for (const p of [ana, bia]) {
      await next(p.socket, "roomHistory", () => p.socket.send({ type: "move", ...INSIDE }));
      await next(p.socket, "board", () => p.socket.send({ type: "boardOpen", room: ROOM }));
    }

    // Conteúdo no quadro permanente da sala + traço em andamento da ana.
    await next(bia.socket, "boardNote", () =>
      ana.socket.send({ type: "boardNoteAdd", ref: 1, x: 100, y: 100, color: "amarelo", text: "publico" }),
    );
    await next(bia.socket, "boardStrokePart", () =>
      ana.socket.send({ type: "boardStroke", ref: 2, color: "preto", points: [10, 10], done: false }),
    );

    // Ana inicia reunião e fecha a porta: ana e bia recebem quadro reservado em branco.
    await next(bia.socket, "board", () => ana.socket.send({ type: "meetingStart", room: ROOM }));
    expect(of(ana.socket, "board").at(-1)).toMatchObject({ secret: false, canClear: true });
    expect(of(bia.socket, "board").at(-1)).toMatchObject({ secret: false, canClear: false });

    const anaSecret = await next(ana.socket, "board", () => ana.socket.send({ type: "meetingClose", room: ROOM, closed: true }));
    await bia.socket.waitFor((m) => m.type === "board" && m.secret === true, "bia recebe reservado");
    expect(anaSecret).toEqual({ type: "board", room: ROOM, secret: true, canClear: true, notes: [], strokes: [] });
    expect(of(bia.socket, "board").at(-1)).toEqual({ type: "board", room: ROOM, secret: true, canClear: false, notes: [], strokes: [] });

    // Pedaço atrasado do traço ref 2 (começado antes de fechar a porta) é ignorado no reservado!
    const latePart = await next(ana.socket, "boardResult", () =>
      ana.socket.send({ type: "boardStroke", ref: 2, color: "preto", points: [20, 20], done: true }),
    );
    expect(latePart).toEqual({ type: "boardResult", ref: 2, result: "changed" });

    // Escrevem no reservado.
    await next(bia.socket, "boardNote", () =>
      ana.socket.send({ type: "boardNoteAdd", ref: 3, x: 200, y: 200, color: "roxo", text: "SEGREDO-RESERVADO" }),
    );

    // Ana (quem conduz) cai enquanto bia fica na sala: após HOST_AWAY_MS a condução passa para bia,
    // e o quadro reservado NÃO é apagado! Bia ganha canClear: true.
    await next(bia.socket, "playerLeft", () => ana.socket.ws.close());
    const biaInherited = await next(bia.socket, "board", () => {
      clock.now += HOST_AWAY_MS;
    });
    expect(biaInherited).toMatchObject({
      secret: true,
      canClear: true,
      notes: [{ text: "SEGREDO-RESERVADO" }],
    });

    // Bia abre a porta: volta o quadro da sala intacto.
    const biaRestored = await next(bia.socket, "board", () => bia.socket.send({ type: "meetingClose", room: ROOM, closed: false }));
    expect(biaRestored).toMatchObject({
      secret: false,
      canClear: true,
      notes: [{ text: "publico" }],
      strokes: [{ points: [10, 10] }],
    });

    // Fecha de novo, escreve segredo e encerra a reunião (meetingEnd): volta o da sala intacto.
    await next(bia.socket, "board", () => bia.socket.send({ type: "meetingClose", room: ROOM, closed: true }));
    await next(bia.socket, "boardNote", () =>
      bia.socket.send({ type: "boardNoteAdd", ref: 4, x: 50, y: 50, color: "rosa", text: "SEGREDO-ENCERRADO" }),
    );
    const afterEnd = await next(bia.socket, "board", () => bia.socket.send({ type: "meetingEnd", room: ROOM }));
    expect(afterEnd).toMatchObject({ secret: false, canClear: true, notes: [{ text: "publico" }] });

    // Inicia outra reunião fechada, escreve outro segredo, e bia cai (sala esvazia -> reunião acaba):
    // endSecret apaga o reservado; caio entra depois e vê só o da sala.
    await next(bia.socket, "board", () => bia.socket.send({ type: "meetingStart", room: ROOM }));
    await next(bia.socket, "board", () => bia.socket.send({ type: "meetingClose", room: ROOM, closed: true }));
    await next(bia.socket, "boardNote", () =>
      bia.socket.send({ type: "boardNoteAdd", ref: 5, x: 50, y: 50, color: "rosa", text: "OUTRO-SEGREDO" }),
    );
    await next(caio.socket, "meetingUpdated", () => bia.socket.ws.close());

    await next(caio.socket, "roomHistory", () => caio.socket.send({ type: "move", ...INSIDE }));
    const caioBoard = await next(caio.socket, "board", () => caio.socket.send({ type: "boardOpen", room: ROOM }));
    expect(caioBoard).toMatchObject({
      secret: false,
      canClear: true,
      notes: [{ text: "publico" }],
    });

    // Nem no banco nem nos logs existe qualquer conteúdo do quadro reservado.
    await server.app.close();
    servers.pop();
    const rawDb = readFileSync(dbFile).toString("latin1");
    expect(rawDb).not.toContain("SEGREDO-RESERVADO");
    expect(rawDb).not.toContain("SEGREDO-ENCERRADO");
    expect(rawDb).not.toContain("OUTRO-SEGREDO");
    expect(server.logs.join("\n")).not.toContain("SEGREDO-RESERVADO");
    expect(server.logs.join("\n")).not.toContain("SEGREDO-ENCERRADO");
    expect(server.logs.join("\n")).not.toContain("OUTRO-SEGREDO");
  });

  it("canClear atualiza ao começar/encerrar reunião e ao virar/deixar de ser admin; convidado não limpa; cota 30/s e zod", async () => {
    const { clock, server, join } = await office({ admins: ["dono"] });
    const ana = await join("ana");
    const bia = await join("bia");
    const caio = await join("caio");

    for (const p of [ana, bia]) {
      await next(p.socket, "roomHistory", () => p.socket.send({ type: "move", ...INSIDE }));
      await next(p.socket, "board", () => p.socket.send({ type: "boardOpen", room: ROOM }));
    }

    await next(bia.socket, "boardNote", () =>
      ana.socket.send({ type: "boardNoteAdd", ref: 1, x: 10, y: 10, color: "amarelo", text: "fica" }),
    );

    // Ana inicia reunião: bia (convidada) não pode limpar.
    await next(bia.socket, "board", () => ana.socket.send({ type: "meetingStart", room: ROOM }));
    expect(of(bia.socket, "board").at(-1)!.canClear).toBe(false);
    bia.socket.send({ type: "boardClear" });
    await settle(bia.socket);
    // Reabre para conferir que não limpou.
    expect((await next(ana.socket, "board", () => ana.socket.send({ type: "boardOpen", room: ROOM }))).notes).toHaveLength(1);

    // Bia vira admin -> recebe canClear: true e consegue limpar!
    const promoted = await next(bia.socket, "board", () => server.admin.setAdmin(bia.id, true));
    expect(promoted.canClear).toBe(true);
    const cleared = await next(ana.socket, "board", () => bia.socket.send({ type: "boardClear" }));
    expect(cleared.notes).toEqual([]);
    expect(cleared.strokes).toEqual([]);

    // Bia deixa de ser admin -> recebe canClear: false.
    const demoted = await next(bia.socket, "board", () => server.admin.setAdmin(bia.id, false));
    expect(demoted.canClear).toBe(false);

    // Ana encerra a reunião -> bia volta a canClear: true.
    const ended = await next(bia.socket, "board", () => ana.socket.send({ type: "meetingEnd", room: ROOM }));
    expect(ended.canClear).toBe(true);

    // Zod inválido fecha só o remetente com 4000 sem derrubar o servidor.
    caio.socket.send({ type: "boardStroke", ref: 1, color: "preto", points: [10, 20, 30], done: true });
    expect(await caio.socket.closed).toBe(CLOSE_CODES.invalidMessage);
    await settle(ana.socket);

    // Limite próprio de 30 mensagens/s do quadro por pessoa (dentro das 50 gerais): excesso descartado sem derrubar.
    clock.now += 2000;
    const resultsBefore = of(ana.socket, "boardResult").length;
    for (let i = 1; i <= 35; i++) {
      ana.socket.send({ type: "boardNoteAdd", ref: 100 + i, x: i, y: i, color: "amarelo", text: String(i) });
    }
    await settle(ana.socket);
    expect(of(ana.socket, "boardResult").length - resultsBefore).toBe(30);
    expect(ana.socket.ws.readyState).toBe(ana.socket.ws.OPEN);
  });

  it("grava ao desligar o servidor, sobrevive a reinício, troca de aba solta hold e mapa sem a sala antiga não quebra", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wf-board-restart-"));
    tempDirs.push(dir);
    const dbFile = join(dir, "office.db");
    const clock = { now: BASE };

    const first = await office({ dbFile, clock });
    const ana = await first.join("ana");
    const bia = await first.join("bia");
    for (const p of [ana, bia]) {
      await next(p.socket, "roomHistory", () => p.socket.send({ type: "move", ...INSIDE }));
      await next(p.socket, "board", () => p.socket.send({ type: "boardOpen", room: ROOM }));
    }

    await next(bia.socket, "boardNote", () =>
      ana.socket.send({ type: "boardNoteAdd", ref: 1, x: 300, y: 150, color: "verde", text: "persiste" }),
    );
    await next(bia.socket, "boardNote", () => ana.socket.send({ type: "boardNoteHold", id: 1 }));
    // Troca de aba da ana solta o hold e a nova aba não recebe eventos antes de abrir o quadro.
    const anaNewTab = await ana.enter();
    await bia.socket.waitFor((m) => m.type === "boardNote" && (m.note as BoardNote).heldBy === null, "troca de aba solta hold");
    await next(bia.socket, "boardStrokePart", () =>
      bia.socket.send({ type: "boardStroke", ref: 2, color: "azul", points: [40, 50, 60, 70], done: true }),
    );
    await settle(anaNewTab);
    expect(boardMessages(anaNewTab)).toEqual([]);

    // Desliga antes dos 2 s do debounce: o hook de encerramento grava no banco!
    await first.server.app.close();
    servers.pop();

    // Reabre com o mesmo mapa: post-it e traço estão intactos, sem nada preso.
    const second = await office({ dbFile, clock });
    const bia2 = await second.join("bia");
    await next(bia2.socket, "roomHistory", () => bia2.socket.send({ type: "move", ...INSIDE }));
    const reopened = await next(bia2.socket, "board", () => bia2.socket.send({ type: "boardOpen", room: ROOM }));
    expect(reopened).toEqual({
      type: "board",
      room: ROOM,
      secret: false,
      canClear: true,
      notes: [{ id: 1, rev: 1, x: 300, y: 150, color: "verde", text: "persiste", heldBy: null }],
      strokes: [{ id: 2, color: "azul", points: [40, 50, 60, 70] }] satisfies BoardStroke[],
    });

    await second.server.app.close();
    servers.pop();

    // Troca o mapa: sala "reuniao" não existe mais -> não quebra nada e boardOpen nela é ignorado.
    const rawMap = readFileSync(REPO_MAP, "utf8").replaceAll('"reuniao"', '"outra-sala"');
    const swappedMap = join(dir, "swapped.tmj");
    writeFileSync(swappedMap, rawMap);
    const mapJson = JSON.parse(rawMap) as { tilesets: { image: string }[] };
    const tilesetName = mapJson.tilesets[0]!.image;
    writeFileSync(join(dir, tilesetName), readFileSync(join(REPO_MAP, "..", tilesetName)));

    const third = await office({ dbFile, clock, mapFile: swappedMap });
    const bia3 = await third.join("bia");
    bia3.socket.send({ type: "boardOpen", room: ROOM });
    await settle(bia3.socket);
    expect(boardMessages(bia3.socket)).toEqual([]);
  });
});
