import type { AgentInfo, ServerToClient } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { OfficeState } from "../src/office/office-state";

const agent = (id: string, ownerId: number, label: string): AgentInfo => ({
  id,
  ownerId,
  ownerName: ownerId === 1 ? "ana" : "bia",
  label,
  status: "idle",
  connected: true,
  ownerAway: false,
});
const A1 = "0b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4b";
const A2 = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const A3 = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a";

const welcome = (): ServerToClient => ({
  type: "welcome",
  protocol: 2,
  me: { id: 1, name: "ana", isAdmin: true, isOwner: false, deskId: "mesa-1" },
  players: [{ id: 1, name: "ana", x: 232, y: 184, dir: "down", moving: false }],
  agents: [agent(A1, 1, "loja"), agent(A2, 1, "api"), agent(A3, 2, "site")],
  desks: [
    { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false },
    { id: "mesa-2", ownerId: 2, ownerName: "bia", closed: false },
    { id: "mesa-3", ownerId: null, ownerName: null, closed: false },
  ],
  chat: [{ id: 1, fromId: 2, name: "bia", text: "oi", at: 1 }],
});

describe("OfficeState", () => {
  it("monta tudo a partir do welcome e avisa quem assina", () => {
    const state = new OfficeState();
    let calls = 0;
    const unsubscribe = state.subscribe(() => calls++);
    state.apply(welcome());
    expect(state.me?.deskId).toBe("mesa-1");
    expect(state.players.get(1)?.x).toBe(232);
    expect(state.agents.size).toBe(3);
    expect(state.desks.get("mesa-2")?.ownerName).toBe("bia");
    expect(state.chat.map((entry) => entry.text)).toEqual(["oi"]);
    expect(calls).toBe(1);
    expect(state.version).toBe(1);
    unsubscribe();
    state.apply({ type: "playerLeft", playerId: 1 });
    expect(calls).toBe(1);
  });

  it("acompanha jogadores, agentes, mesas e chat; quadros não mexem no estado", () => {
    const state = new OfficeState();
    state.apply(welcome());
    state.apply({ type: "playerJoined", player: { id: 2, name: "bia", x: 10, y: 10, dir: "down", moving: false } });
    state.apply({ type: "playerMoved", playerId: 2, x: 50, y: 60, dir: "left", moving: true });
    state.apply({ type: "playerMoved", playerId: 99, x: 1, y: 1, dir: "up", moving: true });
    expect(state.players.get(2)).toMatchObject({ x: 50, y: 60, dir: "left", moving: true });
    expect(state.players.has(99)).toBe(false);
    state.apply({ type: "agentUpdated", agent: { ...agent(A3, 2, "site"), ownerAway: true } });
    expect(state.agents.get(A3)?.ownerAway).toBe(true);
    // Quem o dono deixou digitar e quem assiste (#73) chegam no agentUpdated.
    state.apply({ type: "agentUpdated", agent: { ...agent(A3, 2, "site"), canShare: true, sharedWith: 3, watchers: [3, 4] } });
    expect(state.agents.get(A3)).toMatchObject({ canShare: true, sharedWith: 3, watchers: [3, 4] });
    state.apply({ type: "agentUpdated", agent: { ...agent(A3, 2, "site"), canShare: true, sharedWith: null, watchers: [4] } });
    expect(state.agents.get(A3)?.sharedWith).toBeNull();
    state.apply({ type: "agentRemoved", agentId: A2 });
    expect(state.agents.has(A2)).toBe(false);
    state.apply({ type: "deskUpdated", desk: { id: "mesa-1", ownerId: null, ownerName: null, closed: false } });
    state.apply({ type: "deskUpdated", desk: { id: "mesa-3", ownerId: 1, ownerName: "ana", closed: false } });
    expect(state.me?.deskId).toBe("mesa-3");
    const version = state.version;
    state.apply({ type: "frame", agentId: A1, seq: 1, key: true, cols: 2, rows: 1, cursor: { x: 0, y: 0, visible: true }, lines: [[0, "oi"]] });
    state.apply({ type: "watchEnded", agentId: A1, reason: "agent-gone" });
    expect(state.version).toBe(version);
  });

  it("playerAppearance troca só a aparência daquele jogador; id desconhecido não faz nada", () => {
    const state = new OfficeState();
    state.apply(welcome());
    const version = state.version;
    state.apply({ type: "playerAppearance", playerId: 1, appearance: { qualquer: "coisa" } });
    expect(state.players.get(1)).toEqual({ id: 1, name: "ana", x: 232, y: 184, dir: "down", moving: false, appearance: { qualquer: "coisa" } });
    expect(state.version).toBe(version + 1);
    state.apply({ type: "playerAppearance", playerId: 99, appearance: null });
    expect(state.players.has(99)).toBe(false);
    expect(state.version).toBe(version + 1);
  });

  it("guarda no máximo 200 mensagens de chat", () => {
    const state = new OfficeState();
    state.apply(welcome());
    for (let i = 2; i <= 210; i++) state.apply({ type: "chat", id: i, fromId: 1, name: "ana", text: `m${i}`, at: i });
    expect(state.chat).toHaveLength(200);
    expect(state.chat[0]?.id).toBe(11);
    expect(state.chat.at(-1)).toEqual({ id: 210, fromId: 1, name: "ana", text: "m210", at: 210 });
  });

  it("agentes de uma mesa, na ordem do rótulo; mesa livre ou desconhecida não tem agentes", () => {
    const state = new OfficeState();
    state.apply(welcome());
    expect(state.agentsAtDesk("mesa-1").map((a) => a.label)).toEqual(["api", "loja"]);
    expect(state.agentsAtDesk("mesa-2").map((a) => a.label)).toEqual(["site"]);
    expect(state.agentsAtDesk("mesa-3")).toEqual([]);
    expect(state.agentsAtDesk("mesa-9")).toEqual([]);
  });
});

describe("OfficeState — playerRenamed", () => {
  it("troca o nome do jogador, do próprio me, das mesas e dos agentes dele; o chat antigo fica", async () => {
    const { OfficeState } = await import("../src/office/office-state");
    const state = new OfficeState();
    const agentId = "6f1c6f5e-8d33-4a8a-9b55-7d0c1d4d2b11";
    state.apply({
      type: "welcome",
      protocol: 2,
      me: { id: 1, name: "ana", isAdmin: false, isOwner: false, deskId: "mesa-1" },
      players: [{ id: 1, name: "ana", x: 0, y: 0, dir: "down", moving: false }, { id: 2, name: "bia", x: 0, y: 0, dir: "down", moving: false }],
      agents: [{ id: agentId, ownerId: 1, ownerName: "ana", label: "teste", status: "idle", connected: true, ownerAway: false }],
      desks: [{ id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false }, { id: "mesa-2", ownerId: 2, ownerName: "bia", closed: false }],
      chat: [{ id: 1, fromId: 1, name: "ana", text: "oi", at: 1 }],
    });
    state.apply({ type: "playerRenamed", playerId: 1, name: "Chefe" });
    expect(state.me?.name).toBe("Chefe");
    expect(state.players.get(1)?.name).toBe("Chefe");
    expect(state.players.get(2)?.name).toBe("bia");
    expect(state.desks.get("mesa-1")?.ownerName).toBe("Chefe");
    expect(state.desks.get("mesa-2")?.ownerName).toBe("bia");
    expect(state.agents.get(agentId)?.ownerName).toBe("Chefe");
    expect(state.chat[0]?.name).toBe("ana");
  });
});

describe("digitando e bolhas (#57)", () => {
  const bia = { id: 2, name: "bia", x: 300, y: 184, dir: "down" as const, moving: false };
  const withBia = (): OfficeState => {
    const state = new OfficeState();
    state.apply(welcome());
    state.apply({ type: "playerJoined", player: bia });
    return state;
  };

  it("guarda as features do welcome, e [] sem o campo", () => {
    const state = new OfficeState();
    state.apply({ ...welcome(), features: ["typing"] } as ServerToClient);
    expect(state.features).toEqual(["typing"]);
    state.apply(welcome());
    expect(state.features).toEqual([]);
  });

  it("playerTyping liga e desliga quem está digitando; de quem não está no mapa, ignora", () => {
    const state = withBia();
    state.apply({ type: "playerTyping", playerId: 2, active: true });
    expect(state.typing.has(2)).toBe(true);
    state.apply({ type: "playerTyping", playerId: 2, active: false });
    expect(state.typing.has(2)).toBe(false);
    state.apply({ type: "playerTyping", playerId: 9, active: true });
    expect(state.typing.has(9)).toBe(false);
  });

  it("a mensagem de quem digitava apaga os pontinhos e vai ao onLiveChat; sair também apaga", () => {
    const state = withBia();
    const live: string[] = [];
    state.onLiveChat((entry) => live.push(`${entry.fromId}:${entry.text}`));
    state.apply({ type: "playerTyping", playerId: 2, active: true });
    state.apply({ type: "chat", id: 2, fromId: 2, name: "bia", text: "bom dia", at: 2 });
    expect(state.typing.has(2)).toBe(false);
    expect(live).toEqual(["2:bom dia"]);
    state.apply({ type: "playerTyping", playerId: 2, active: true });
    state.apply({ type: "playerLeft", playerId: 2 });
    expect(state.typing.has(2)).toBe(false);
  });

  it("o histórico do welcome não vai ao onLiveChat, e um welcome novo zera o digitando", () => {
    const state = withBia();
    const live: number[] = [];
    state.onLiveChat((entry) => live.push(entry.id));
    state.apply({ type: "playerTyping", playerId: 2, active: true });
    state.apply({ ...welcome(), players: [...(welcome() as { players: unknown[] }).players, bia], chat: [1, 2, 3].map((id) => ({ id, fromId: 2, name: "bia", text: "x", at: id })) } as ServerToClient);
    expect(live).toEqual([]);
    expect(state.typing.size).toBe(0);
  });
});

describe("status da pessoa (#60)", () => {
  it("playerStatus atualiza o status do jogador; para id desconhecido não muda nada", () => {
    const state = new OfficeState();
    state.apply(welcome());
    state.apply({ type: "playerJoined", player: { id: 2, name: "bia", x: 10, y: 10, dir: "down", moving: false } });
    const version = state.version;
    state.apply({ type: "playerStatus", playerId: 2, status: "busy" });
    expect(state.players.get(2)?.status).toBe("busy");
    expect(state.version).toBe(version + 1);
    state.apply({ type: "playerStatus", playerId: 99, status: "away" });
    expect(state.players.has(99)).toBe(false);
    expect(state.version).toBe(version + 1);
  });

  it("setMyStatus atualiza o próprio jogador na hora", () => {
    const state = new OfficeState();
    state.setMyStatus("busy"); // antes do welcome: não quebra
    expect(state.version).toBe(0);
    state.apply(welcome());
    const version = state.version;
    state.setMyStatus("busy");
    expect(state.players.get(1)?.status).toBe("busy");
    expect(state.version).toBe(version + 1);
    state.setMyStatus("busy");
    expect(state.version).toBe(version + 1);
  });

  it("o foco (#177) chega com o Ocupado e some com a próxima troca; o seu vale na hora", () => {
    const state = new OfficeState();
    state.apply(welcome());
    state.apply({ type: "playerJoined", player: { id: 2, name: "bia", x: 10, y: 10, dir: "down", moving: false } });
    state.apply({ type: "playerStatus", playerId: 2, status: "busy", focus: { until: 5_000 } });
    expect(state.players.get(2)).toMatchObject({ status: "busy", focus: { until: 5_000 } });
    state.apply({ type: "playerStatus", playerId: 2, status: "busy" });
    expect(state.players.get(2)?.focus).toBeUndefined();

    state.setMyStatus("busy", { until: null });
    expect(state.players.get(1)).toMatchObject({ status: "busy", focus: { until: null } });
    const version = state.version;
    state.setMyStatus("busy", { until: 9_000 });
    state.setMyStatus("busy");
    expect(state.players.get(1)?.focus).toBeUndefined();
    expect(state.version).toBe(version + 2);
  });
});

describe("reações (#59)", () => {
  it("playerReacted chama o ouvinte com (playerId, reaction) e não toca no version", () => {
    const state = new OfficeState();
    state.apply(welcome());
    const version = state.version;
    let notified = 0;
    state.subscribe(() => notified++);
    const heard: Array<[number, string]> = [];
    const off = state.onLiveReaction((playerId, reaction) => heard.push([playerId, reaction]));

    state.apply({ type: "playerReacted", playerId: 2, reaction: "party" });
    expect(heard).toEqual([[2, "party"]]);
    expect(state.version).toBe(version);
    expect(notified).toBe(0);

    off();
    state.apply({ type: "playerReacted", playerId: 2, reaction: "thumbs" });
    expect(heard).toEqual([[2, "party"]]);
  });
});

describe("trocar de mesa (#63)", () => {
  it("deskClaimFailed chama o ouvinte com (deskId, reason) e não toca no version", () => {
    const state = new OfficeState();
    state.apply(welcome());
    const version = state.version;
    const heard: Array<[string, string]> = [];
    const off = state.onDeskClaimFailed((deskId, reason) => heard.push([deskId, reason]));
    state.apply({ type: "deskClaimFailed", deskId: "mesa-3", reason: "taken" });
    expect(heard).toEqual([["mesa-3", "taken"]]);
    expect(state.version).toBe(version);
    off();
    state.apply({ type: "deskClaimFailed", deskId: "mesa-3", reason: "unknown" });
    expect(heard).toHaveLength(1);
  });
});

describe("escolher a mesa ao entrar (#68)", () => {
  it("o welcome com choosing liga a escolha; o welcome seguinte, sem ele, desliga", () => {
    const state = new OfficeState();
    const base = welcome() as Extract<ServerToClient, { type: "welcome" }>;
    state.apply({ ...base, me: { ...base.me, deskId: null }, players: [], choosing: true });
    expect(state.choosing).toBe(true);
    state.apply(welcome());
    expect(state.choosing).toBe(false);
  });
});

describe("OfficeState: papéis (#71)", () => {
  it("playerRole muda o papel do jogador e, se for você, o seu admin", () => {
    const state = new OfficeState();
    state.apply(welcome());
    state.apply({ type: "playerJoined", player: { id: 2, name: "bia", x: 0, y: 0, dir: "down", moving: false } });
    state.apply({ type: "playerRole", playerId: 2, role: "admin" });
    expect(state.players.get(2)?.role).toBe("admin");
    state.apply({ type: "playerRole", playerId: 2, role: null });
    expect(state.players.get(2)?.role).toBeUndefined();
    state.apply({ type: "playerRole", playerId: 1, role: null });
    expect(state.me).toMatchObject({ isAdmin: false, isOwner: false });
    state.apply({ type: "playerRole", playerId: 1, role: "admin" });
    expect(state.me).toMatchObject({ isAdmin: true, isOwner: false });
    expect(state.players.get(1)?.role).toBe("admin");
  });
});

describe("OfficeState: quem está transmitindo (#118)", () => {
  it("playerSharing liga e desliga; para id desconhecido não muda nada", () => {
    const state = new OfficeState();
    state.apply(welcome());
    state.apply({ type: "playerSharing", playerId: 1, active: true });
    expect(state.players.get(1)?.sharing).toBe(true);
    state.apply({ type: "playerSharing", playerId: 1, active: false });
    expect(state.players.get(1)?.sharing).toBe(false);
    const { version } = state;
    state.apply({ type: "playerSharing", playerId: 99, active: true });
    expect(state.players.has(99)).toBe(false);
    expect(state.version).toBe(version);
  });
});

describe("OfficeState: recado (#77)", () => {
  it("o welcome traz o recado, playerStatusNote troca e apaga, e myStatusNote é o seu", () => {
    const state = new OfficeState();
    const start = welcome() as Extract<ServerToClient, { type: "welcome" }>;
    state.apply({ ...start, players: [{ ...start.players[0]!, statusNote: "em reunião" }] });
    expect(state.myStatusNote).toBe("em reunião");
    state.apply({ type: "playerJoined", player: { id: 2, name: "bia", x: 0, y: 0, dir: "down", moving: false } });
    state.apply({ type: "playerStatusNote", playerId: 2, note: "almoço" });
    expect(state.players.get(2)?.statusNote).toBe("almoço");
    state.apply({ type: "playerStatusNote", playerId: 2, note: null });
    expect(state.players.get(2)?.statusNote).toBeUndefined();
    state.apply({ type: "playerStatusNote", playerId: 1, note: null });
    expect(state.myStatusNote).toBeNull();
  });
});

describe("OfficeState: aviso dos agentes (#72)", () => {
  it("setAttention liga e apaga o aviso de um agente e avisa quem assina; o agente que sai leva o aviso junto", () => {
    const state = new OfficeState();
    state.apply(welcome());
    let calls = 0;
    state.subscribe(() => calls++);
    state.setAttention(A1, "done");
    expect(state.attention.get(A1)).toBe("done");
    expect(calls).toBe(1);
    state.setAttention(A1, "done");
    expect(calls).toBe(1);
    state.setAttention(A1, null);
    expect(state.attention.has(A1)).toBe(false);
    state.setAttention(A2, "waiting");
    state.apply({ type: "agentRemoved", agentId: A2 });
    expect(state.attention.has(A2)).toBe(false);
  });
});

describe("OfficeState: mensagens privadas (#76)", () => {
  const bia = { id: 2, name: "bia", x: 0, y: 0, dir: "down" as const, moving: false };
  const pm = (id: number, fromId: number, toId: number, text: string) => ({ id, fromId, toId, name: fromId === 1 ? "ana" : "bia", text, at: id });

  it("o welcome separa as privadas por pessoa, fora do chat geral, e guarda o nome de quem está do outro lado", () => {
    const state = new OfficeState();
    state.apply({ ...welcome(), privateChats: [pm(1, 2, 1, "oi"), pm(2, 1, 2, "olá")] } as ServerToClient);
    expect(state.privates.get(2)?.map((entry) => entry.text)).toEqual(["oi", "olá"]);
    expect(state.chat.map((entry) => entry.text)).toEqual(["oi"]);
    expect(state.privateName(2)).toBe("bia");
  });

  it("a privada ao vivo vai para a conversa certa e avisa os ouvintes; a sua para quem você mandou", () => {
    const state = new OfficeState();
    state.apply(welcome());
    state.apply({ type: "playerJoined", player: bia });
    const heard: number[] = [];
    state.onLivePrivate((entry) => heard.push(entry.id));
    state.apply({ type: "privateChat", ...pm(5, 2, 1, "segredo") });
    state.apply({ type: "privateChat", ...pm(6, 1, 2, "ok") });
    expect(state.privates.get(2)?.map((entry) => entry.text)).toEqual(["segredo", "ok"]);
    expect(heard).toEqual([5, 6]);
    expect(state.chat).toHaveLength(1);
  });

  it("guarda no máximo 50 por conversa", () => {
    const state = new OfficeState();
    state.apply(welcome());
    for (let id = 1; id <= 51; id++) state.apply({ type: "privateChat", ...pm(id, 2, 1, `m${id}`) });
    expect(state.privates.get(2)).toHaveLength(50);
    expect(state.privates.get(2)?.[0]?.text).toBe("m2");
  });

  it("depois de playerRenamed, a conversa mostra o nome novo, também com a pessoa fora", () => {
    const state = new OfficeState();
    state.apply({ ...welcome(), privateChats: [pm(1, 2, 1, "oi")] } as ServerToClient);
    state.apply({ type: "playerRenamed", playerId: 2, name: "beatriz" });
    expect(state.privateName(2)).toBe("beatriz");
  });

  it("quem sai do escritório sem ter trocado mensagem continua com nome na conversa", () => {
    const state = new OfficeState();
    state.apply(welcome());
    state.apply({ type: "playerJoined", player: bia });
    state.apply({ type: "playerLeft", playerId: 2 });
    expect(state.privateName(2)).toBe("bia");
  });

  it("privateFailed chega aos ouvintes com o destinatário", () => {
    const state = new OfficeState();
    state.apply(welcome());
    const failed: number[] = [];
    state.onPrivateFailed((toId) => failed.push(toId));
    state.apply({ type: "privateFailed", toId: 2, reason: "offline" });
    expect(failed).toEqual([2]);
  });
});

describe("cutucar (#107)", () => {
  it("quem cutucou e o resultado chegam aos ouvintes, sem redesenhar", () => {
    const state = new OfficeState();
    state.apply(welcome());
    const heard: unknown[] = [];
    state.onNudged((fromId, name) => heard.push([fromId, name]));
    const off = state.onNudgeResult((toId, result) => heard.push([toId, result]));
    const before = state.version;
    state.apply({ type: "nudged", fromId: 2, name: "bia" });
    state.apply({ type: "nudgeResult", toId: 2, result: "tooSoon" });
    off();
    state.apply({ type: "nudgeResult", toId: 2, result: "sent" });
    expect(heard).toEqual([[2, "bia"], [2, "tooSoon"]]);
    expect(state.version).toBe(before);
  });
});

describe("chat da sala (#78)", () => {
  const roomChat = (id: number, room = "reuniao"): ServerToClient => ({ type: "chat", id, fromId: 2, name: "bia", text: "na sala", at: id, room });

  it("roomHistory abre a sala com a conversa; o chat com room vai para a sala, não para o geral, e passa pela bolha", () => {
    const state = new OfficeState();
    state.apply(welcome());
    const live: number[] = [];
    state.onLiveChat((entry) => live.push(entry.id));
    state.apply({ type: "roomHistory", room: "reuniao", chat: [{ id: 3, fromId: 2, name: "bia", text: "antes", at: 3, room: "reuniao" }] });
    expect(state.room).toBe("reuniao");
    state.apply(roomChat(4));
    expect(state.roomChat.map((entry) => entry.id)).toEqual([3, 4]);
    expect(state.chat.some((entry) => entry.id === 4)).toBe(false);
    expect(live).toEqual([4]);
  });

  it("roomLeft esquece a conversa (só da sala atual); chat de outra sala é ignorado; o welcome zera a sala", () => {
    const state = new OfficeState();
    state.apply(welcome());
    state.apply({ type: "roomHistory", room: "reuniao", chat: [] });
    state.apply(roomChat(5, "outra"));
    expect(state.roomChat).toEqual([]);
    state.apply(roomChat(6));
    state.apply({ type: "roomLeft", room: "outra" });
    expect(state.roomChat).toHaveLength(1);
    state.apply({ type: "roomLeft", room: "reuniao" });
    expect(state.room).toBeNull();
    expect(state.roomChat).toEqual([]);
    state.apply({ type: "roomHistory", room: "reuniao", chat: [] });
    state.apply(welcome());
    expect(state.room).toBeNull();
  });
});

describe("OfficeState: porta (#65)", () => {
  const bia = { id: 2, name: "bia", x: 10, y: 10, dir: "down" as const, moving: false };
  const carla = { id: 3, name: "carla", x: 10, y: 10, dir: "down" as const, moving: false };
  const setup = () => {
    let now = 100_000;
    const state = new OfficeState(() => now);
    const doors: string[] = [];
    state.onDoor((player) => doors.push(player.name));
    return { state, doors, advance: (ms: number) => (now += ms) };
  };

  it("o welcome não toca; outra pessoa entrando toca; a própria entrada não", () => {
    const { state, doors, advance } = setup();
    state.apply({ ...welcome(), players: [{ id: 1, name: "ana", x: 0, y: 0, dir: "down", moving: false }, bia] } as ServerToClient);
    expect(doors).toEqual([]);
    state.apply({ type: "playerJoined", player: carla });
    expect(doors).toEqual(["carla"]);
    advance(5_000);
    state.apply({ type: "playerJoined", player: { ...bia, id: 1, name: "ana" } });
    expect(doors).toEqual(["carla"]);
  });

  it("reconexão: o id do jogador é o da conta, então sair e voltar em 3 s não toca; em 20 s toca", () => {
    const { state, doors, advance } = setup();
    state.apply(welcome());
    state.apply({ type: "playerJoined", player: bia });
    expect(doors).toEqual(["bia"]);
    advance(10_000);
    state.apply({ type: "playerLeft", playerId: 2 });
    advance(3_000);
    state.apply({ type: "playerJoined", player: bia });
    expect(doors).toEqual(["bia"]);
    state.apply({ type: "playerLeft", playerId: 2 });
    advance(20_000);
    state.apply({ type: "playerJoined", player: bia });
    expect(doors).toEqual(["bia", "bia"]);
  });

  it("dez entrando no mesmo segundo: uma porta só; quem cancela a assinatura não recebe mais", () => {
    const { state, doors, advance } = setup();
    state.apply(welcome());
    for (let id = 10; id < 20; id++) {
      state.apply({ type: "playerJoined", player: { ...bia, id, name: `p${id}` } });
      advance(100);
    }
    expect(doors).toEqual(["p10"]);
    const other: string[] = [];
    const off = state.onDoor((player) => other.push(player.name));
    off();
    advance(5_000);
    state.apply({ type: "playerJoined", player: carla });
    expect(other).toEqual([]);
    expect(doors).toEqual(["p10", "carla"]);
  });
});

describe("a recusa na porta da mesa fechada (#109)", () => {
  it("o movimento com o próprio id avisa a cena; o dos outros, não", () => {
    const state = new OfficeState();
    state.apply({ ...welcome(), players: [{ id: 1, name: "ana", x: 1, y: 1, dir: "down", moving: false }, { id: 2, name: "bia", x: 2, y: 2, dir: "down", moving: false }] } as ServerToClient);
    const back: unknown[] = [];
    const off = state.onPushedBack((at) => back.push(at));
    state.apply({ type: "playerMoved", playerId: 2, x: 5, y: 6, dir: "up", moving: true });
    expect(back).toEqual([]);
    state.apply({ type: "playerMoved", playerId: 1, x: 7, y: 8, dir: "up", moving: false });
    expect(back).toEqual([{ x: 7, y: 8 }]);
    off();
  });

  it("a decoração vem no welcome e muda com o aviso, dizendo quem mudou; num servidor sem ela, vale a da planta (#127)", () => {
    const state = new OfficeState();
    const changes: string[] = [];
    state.onDecorUpdated((by) => changes.push(by.name));
    expect(state.decor).toEqual({ rev: 0, pieces: null });
    const pieces = [{ sprite: "bin", x: 10, y: 20 }];
    state.apply({ ...welcome(), decor: { rev: 3, pieces } } as ServerToClient);
    expect(state.decor).toEqual({ rev: 3, pieces });
    expect(changes).toEqual([]);
    state.apply({ type: "decorUpdated", rev: 4, pieces: null, by: { id: 2, name: "bia" } });
    expect(state.decor).toEqual({ rev: 4, pieces: null });
    expect(changes).toEqual(["bia"]);
    state.apply(welcome());
    expect(state.decor).toEqual({ rev: 0, pieces: null });
  });

  it("a vez de decorar e a recusa chegam a quem escuta, sem redesenhar a página (#127)", () => {
    const state = new OfficeState();
    state.apply(welcome());
    const { version } = state;
    const got: unknown[] = [];
    state.onDecorTurn((by) => got.push(by));
    const off = state.onDecorRefused((reason) => got.push(reason));
    state.apply({ type: "decorTurn", by: { id: 2, name: "bia" } });
    state.apply({ type: "decorTurn", by: null });
    state.apply({ type: "decorRefused", reason: "rev" });
    off();
    state.apply({ type: "decorRefused", reason: "turn" });
    expect(got).toEqual([{ id: 2, name: "bia" }, null, "rev"]);
    expect(state.version).toBe(version);
  });
});
