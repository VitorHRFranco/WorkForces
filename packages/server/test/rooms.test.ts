import { ROOM_HISTORY, type ChatEntry } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { RoomLog } from "../src/realtime/room-log.js";
import { TYPING_TTL_MS } from "../src/realtime/typing.js";
import { clientSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { createUser } from "./helpers/setup.js";
import { waitUntil } from "./helpers/wait.js";

const INSIDE = { x: 680, y: 480, dir: "down", moving: false } as const;
const OUTSIDE = { x: 288, y: 304, dir: "down", moving: false } as const;

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

async function setup(options: { typingSweepMs?: number; now?: () => number } = {}) {
  const server = await startLiveServer(options);
  servers.push(server);
  const person = async (name: string) => {
    const user = await createUser(server.accounts, name);
    return { user, sessionId: server.accounts.sessions.create(user.id) };
  };
  const tab = async (sessionId: string) => {
    const socket = clientSocket(server, sessionId);
    await socket.waitFor((m) => m.type === "welcome", "welcome");
    return socket;
  };
  const enterRoom = async (socket: TestSocket) => {
    const before = socket.messages.filter((m) => m.type === "roomHistory").length;
    socket.send({ type: "move", ...INSIDE });
    await waitUntil(() => socket.messages.filter((m) => m.type === "roomHistory").length > before, 5000, "roomHistory ao entrar");
    return socket.messages.filter((m) => m.type === "roomHistory")[before]!;
  };
  const leaveRoom = async (socket: TestSocket, watcher: TestSocket, playerId: number) => {
    const before = watcher.messages.filter((m) => m.type === "playerMoved" && m.playerId === playerId && m.x === OUTSIDE.x && m.y === OUTSIDE.y).length;
    socket.send({ type: "move", ...OUTSIDE });
    await waitUntil(
      () => watcher.messages.filter((m) => m.type === "playerMoved" && m.playerId === playerId && m.x === OUTSIDE.x && m.y === OUTSIDE.y).length > before,
      5000,
      "playerMoved fora da sala",
    );
  };
  return { server, person, tab, enterRoom, leaveRoom };
}

describe("sala com chat próprio (#78)", () => {
  it("chat na sala chega só a quem está dentro, com room; fora não recebe", async () => {
    const { person, tab, enterRoom } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);
    const carlaTab = await tab(carla.sessionId);

    await enterRoom(anaTab);
    await enterRoom(biaTab);

    anaTab.send({ type: "chat", text: "só na reunião", room: "reuniao" });
    const onAna = await anaTab.waitFor((m) => m.type === "chat" && m.text === "só na reunião", "chat da sala na ana");
    const onBia = await biaTab.waitFor((m) => m.type === "chat" && m.text === "só na reunião", "chat da sala na bia");
    expect(onAna).toMatchObject({ type: "chat", fromId: ana.user.id, name: "ana", text: "só na reunião", room: "reuniao" });
    expect(onBia).toEqual(onAna);

    // Manda um chat geral da carla e espera chegar nela: prova que nada anterior ficou pendente.
    carlaTab.send({ type: "chat", text: "oi escritório" });
    const generalOnCarla = await carlaTab.waitFor((m) => m.type === "chat" && m.text === "oi escritório", "chat geral na carla");
    expect(generalOnCarla.room).toBeUndefined();
    expect(carlaTab.messages.filter((m) => m.type === "chat" && m.text === "só na reunião")).toEqual([]);
    // Ids vêm do mesmo contador crescente (sem colisão entre sala e geral).
    expect(generalOnCarla.id).toBe((onAna.id as number) + 1);
  });

  it("chat de quem está fora chega a todos sem room", async () => {
    const { person, tab, enterRoom } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);
    const carlaTab = await tab(carla.sessionId);

    await enterRoom(anaTab);
    await enterRoom(biaTab);

    carlaTab.send({ type: "chat", text: "almoço?" });
    const onAna = await anaTab.waitFor((m) => m.type === "chat" && m.text === "almoço?", "geral na ana");
    const onBia = await biaTab.waitFor((m) => m.type === "chat" && m.text === "almoço?", "geral na bia");
    const onCarla = await carlaTab.waitFor((m) => m.type === "chat" && m.text === "almoço?", "geral na carla");
    expect(onAna.room).toBeUndefined();
    expect(onBia.room).toBeUndefined();
    expect(onCarla.room).toBeUndefined();
  });

  it("chat sem room, de dentro da sala, chega a todos sem room (geral; também é o que um app antigo manda)", async () => {
    const { person, tab, enterRoom } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);
    const carlaTab = await tab(carla.sessionId);

    await enterRoom(anaTab);
    await enterRoom(biaTab);

    anaTab.send({ type: "chat", text: "aviso geral" });
    const onAna = await anaTab.waitFor((m) => m.type === "chat" && m.text === "aviso geral", "office na ana");
    const onBia = await biaTab.waitFor((m) => m.type === "chat" && m.text === "aviso geral", "office na bia");
    const onCarla = await carlaTab.waitFor((m) => m.type === "chat" && m.text === "aviso geral", "office na carla");
    expect(onAna.room).toBeUndefined();
    expect(onBia.room).toBeUndefined();
    expect(onCarla.room).toBeUndefined();
  });

  it("typing na sala chega só a quem está dentro, e sair da sala encerra o typing para quem ficou", async () => {
    const { person, tab, enterRoom, leaveRoom } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);
    const carlaTab = await tab(carla.sessionId);

    await enterRoom(anaTab);
    await enterRoom(biaTab);

    anaTab.send({ type: "typing", active: true, room: "reuniao" });
    await biaTab.waitFor((m) => m.type === "playerTyping" && m.playerId === ana.user.id && m.active === true, "typing da ana na bia");

    // Ana sai da sala enquanto digitava: bia recebe active: false, carla continua sem receber nada.
    await leaveRoom(anaTab, carlaTab, ana.user.id);
    await biaTab.waitFor((m) => m.type === "playerTyping" && m.playerId === ana.user.id && m.active === false, "fim do typing na bia");

    carlaTab.send({ type: "chat", text: "barreira" });
    await carlaTab.waitFor((m) => m.type === "chat" && m.text === "barreira", "barreira na carla");
    expect(carlaTab.messages.filter((m) => m.type === "playerTyping")).toEqual([]);
  });

  it("typing vencido na sala (typingSweep) avisa só a sala e não vaza ao escritório", async () => {
    let now = Date.now();
    const { person, tab, enterRoom } = await setup({ typingSweepMs: 20, now: () => now });
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);
    const carlaTab = await tab(carla.sessionId);

    await enterRoom(anaTab);
    await enterRoom(biaTab);

    anaTab.send({ type: "typing", active: true, room: "reuniao" });
    await biaTab.waitFor((m) => m.type === "playerTyping" && m.playerId === ana.user.id && m.active === true, "typing na bia");

    now += TYPING_TTL_MS + 1;
    await biaTab.waitFor((m) => m.type === "playerTyping" && m.playerId === ana.user.id && m.active === false, "fim do typing na bia");

    carlaTab.send({ type: "chat", text: "barreira sweep" });
    await carlaTab.waitFor((m) => m.type === "chat" && m.text === "barreira sweep", "barreira na carla");
    expect(carlaTab.messages.filter((m) => m.type === "playerTyping")).toEqual([]);
  });

  it("carla entra na sala e recebe roomHistory com a conversa; todos saem e ana volta com chat vazio", async () => {
    const { person, tab, enterRoom, leaveRoom } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);
    const carlaTab = await tab(carla.sessionId);

    const first = await enterRoom(anaTab);
    expect(first).toEqual({ type: "roomHistory", room: "reuniao", chat: [] });
    await enterRoom(biaTab);

    anaTab.send({ type: "chat", text: "pauta 1", room: "reuniao" });
    await biaTab.waitFor((m) => m.type === "chat" && m.text === "pauta 1", "pauta 1 na bia");
    biaTab.send({ type: "chat", text: "pauta 2", room: "reuniao" });
    await anaTab.waitFor((m) => m.type === "chat" && m.text === "pauta 2", "pauta 2 na ana");

    const carlaHistory = await enterRoom(carlaTab);
    expect(carlaHistory).toMatchObject({
      type: "roomHistory",
      room: "reuniao",
      chat: [
        expect.objectContaining({ fromId: ana.user.id, text: "pauta 1", room: "reuniao" }),
        expect.objectContaining({ fromId: bia.user.id, text: "pauta 2", room: "reuniao" }),
      ],
    });

    // Todos saem da sala: histórico é apagado quando o último sai.
    await leaveRoom(anaTab, carlaTab, ana.user.id);
    await leaveRoom(biaTab, carlaTab, bia.user.id);
    await leaveRoom(carlaTab, anaTab, carla.user.id);

    const emptyAgain = await enterRoom(anaTab);
    expect(emptyAgain).toEqual({ type: "roomHistory", room: "reuniao", chat: [] });
  });

  it("ana sai da sala e manda chat: vai ao geral (sem room) e chega a carla", async () => {
    const { person, tab, enterRoom, leaveRoom } = await setup();
    const ana = await person("ana");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const carlaTab = await tab(carla.sessionId);

    await enterRoom(anaTab);
    await leaveRoom(anaTab, carlaTab, ana.user.id);

    anaTab.send({ type: "chat", text: "voltei ao geral" });
    const onCarla = await carlaTab.waitFor((m) => m.type === "chat" && m.text === "voltei ao geral", "geral na carla");
    expect(onCarla.room).toBeUndefined();
    expect(onCarla.fromId).toBe(ana.user.id);
  });

  it("welcome anuncia rooms, nunca traz mensagens da sala, e reconectar dentro da sala manda roomHistory logo após", async () => {
    const { person, tab, enterRoom } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);

    expect(anaTab.messages[0]!.features as string[]).toContain("rooms");

    await enterRoom(anaTab);
    await enterRoom(biaTab);
    anaTab.send({ type: "chat", text: "assunto interno", room: "reuniao" });
    await biaTab.waitFor((m) => m.type === "chat" && m.text === "assunto interno", "msg na bia");
    anaTab.send({ type: "chat", text: "recado público" });
    await biaTab.waitFor((m) => m.type === "chat" && m.text === "recado público", "geral na bia");

    // Carla entra depois: welcome tem "rooms" e só o chat geral.
    const carlaTab = await tab(carla.sessionId);
    const carlaWelcome = carlaTab.messages.find((m) => m.type === "welcome")!;
    expect(carlaWelcome.features as string[]).toContain("rooms");
    expect((carlaWelcome.chat as ChatEntry[]).map((c) => c.text)).toEqual(["recado público"]);

    // Bia desconecta (ana continua na sala) e reconecta já dentro da sala: welcome sem sala, seguido de roomHistory.
    biaTab.ws.close();
    await anaTab.waitFor((m) => m.type === "playerLeft" && m.playerId === bia.user.id, "bia saiu");
    const biaBack = await tab(bia.sessionId);
    await biaBack.waitFor((m) => m.type === "roomHistory", "roomHistory ao reconectar");
    expect(biaBack.messages[0]!.type).toBe("welcome");
    expect((biaBack.messages[0]!.chat as ChatEntry[]).map((c) => c.text)).toEqual(["recado público"]);
    expect(biaBack.messages[1]).toMatchObject({
      type: "roomHistory",
      room: "reuniao",
      chat: [expect.objectContaining({ fromId: ana.user.id, text: "assunto interno", room: "reuniao" })],
    });

    // Agora os dois desconectam: a sala esvazia e ao reconectar volta com histórico vazio.
    anaTab.ws.close();
    biaBack.ws.close();
    await carlaTab.waitFor((m) => m.type === "playerLeft" && m.playerId === ana.user.id, "ana saiu");
    await carlaTab.waitFor((m) => m.type === "playerLeft" && m.playerId === bia.user.id, "bia saiu de novo");
    const anaBack = await tab(ana.sessionId);
    const anaHistory = await anaBack.waitFor((m) => m.type === "roomHistory", "roomHistory vazio ao reconectar");
    expect(anaHistory).toEqual({ type: "roomHistory", room: "reuniao", chat: [] });
  });
});

describe("sala: achados da revisão (#78)", () => {
  it("sair da sala manda roomLeft a quem saiu", async () => {
    const { person, tab, enterRoom, leaveRoom } = await setup();
    const ana = await person("ana");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const carlaTab = await tab(carla.sessionId);
    await enterRoom(anaTab);
    await leaveRoom(anaTab, carlaTab, ana.user.id);
    await anaTab.waitFor((m) => m.type === "roomLeft" && m.room === "reuniao", "roomLeft na ana");
  });

  it("chat com room de quem não está nessa sala é descartado, nunca vai ao geral", async () => {
    const { person, tab } = await setup();
    const ana = await person("ana");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const carlaTab = await tab(carla.sessionId);
    anaTab.send({ type: "chat", text: "achei que estava na sala", room: "reuniao" });
    anaTab.send({ type: "chat", text: "barreira" });
    await carlaTab.waitFor((m) => m.type === "chat" && m.text === "barreira", "barreira na carla");
    await anaTab.waitFor((m) => m.type === "chat" && m.text === "barreira", "barreira na ana");
    expect([...anaTab.messages, ...carlaTab.messages].filter((m) => m.type === "chat" && m.text === "achei que estava na sala")).toEqual([]);
  });

  it("quem sai da sala enquanto outro digita lá dentro recebe o fim dos pontinhos", async () => {
    const { person, tab, enterRoom, leaveRoom } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);
    await enterRoom(anaTab);
    await enterRoom(biaTab);
    anaTab.send({ type: "typing", active: true, room: "reuniao" });
    await biaTab.waitFor((m) => m.type === "playerTyping" && m.playerId === ana.user.id && m.active === true, "typing na bia");
    await leaveRoom(biaTab, anaTab, bia.user.id);
    await biaTab.waitFor((m) => m.type === "playerTyping" && m.playerId === ana.user.id && m.active === false, "fim dos pontinhos na bia");
  });

  it("typing com room de quem não está na sala é descartado", async () => {
    const { person, tab } = await setup();
    const ana = await person("ana");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const carlaTab = await tab(carla.sessionId);
    anaTab.send({ type: "typing", active: true, room: "reuniao" });
    anaTab.send({ type: "chat", text: "barreira" });
    await carlaTab.waitFor((m) => m.type === "chat" && m.text === "barreira", "barreira");
    expect(carlaTab.messages.filter((m) => m.type === "playerTyping" && m.active === true)).toEqual([]);
  });
});

describe("RoomLog", () => {
  const entry = (id: number, room = "reuniao"): ChatEntry => ({
    id,
    fromId: 1,
    name: "ana",
    text: `msg ${id}`,
    at: id * 1000,
    room,
  });

  it("guarda no máximo ROOM_HISTORY (100) por sala, isola salas e clear apaga só a sala", () => {
    const log = new RoomLog();
    expect(log.history("reuniao")).toEqual([]);

    log.add("outra", entry(1, "outra"));
    for (let i = 1; i <= ROOM_HISTORY + 5; i++) log.add("reuniao", entry(i));

    const history = log.history("reuniao");
    expect(history).toHaveLength(ROOM_HISTORY);
    expect(history[0]!.id).toBe(6);
    expect(history[history.length - 1]!.id).toBe(ROOM_HISTORY + 5);

    // Mutar a cópia devolvida não altera o log.
    history.pop();
    expect(log.history("reuniao")).toHaveLength(ROOM_HISTORY);

    // Clear apaga só a sala pedida e preserva a outra.
    log.clear("reuniao");
    expect(log.history("reuniao")).toEqual([]);
    expect(log.history("outra").map((m) => m.id)).toEqual([1]);

    // Clear em sala inexistente não falha.
    log.clear("inexistente");
  });
});
