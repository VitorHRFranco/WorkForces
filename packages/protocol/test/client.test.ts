import { describe, expect, it } from "vitest";
import { API_ERROR_CODES, BannedList, ClientToServer, CreateTokenRequest, Credentials, FEATURE_ADMIN, FEATURE_CLAIM_DESK, FEATURE_REACTIONS, FEATURE_STATUS, FEATURE_STATUS_NOTE, FEATURE_TYPING, FOCUS_MAX_MS, LEGACY, Me, normalizeStatusNote, PlayerInfo, REACTIONS, ServerToClient, Welcome } from "../src/index.js";

const agentId = "0b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4b";
const agent = { id: agentId, ownerId: 1, ownerName: "ana", label: "loja", status: "idle", connected: true, ownerAway: false };

describe("ClientToServer", () => {
  it("conhece watch, unwatch e move", () => {
    expect(ClientToServer.safeParse({ type: "watch", agentId }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "unwatch" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "nudge", toId: 2 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "nudge", toId: 0 }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "input", agentId, data: "sair\r" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "watch", agentId: "x" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "move", x: 10.5, y: 20, dir: "left", moving: true }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "move", x: 10, y: 20, dir: "norte", moving: true }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "move", x: "10", y: 20, dir: "up", moving: false }).success).toBe(false);
  });

  it("recusa spawnAgent: o servidor não abre agente (protocolo 2)", () => {
    expect(ClientToServer.safeParse({ type: "spawnAgent", reqId: "a", alias: "loja" }).success).toBe(false);
  });

  it("chat: 1 a 1000 caracteres, sem espaços nas pontas nem controle", () => {
    const chat = (text: string) => ClientToServer.safeParse({ type: "chat", text }).success;
    expect(chat("oi, tudo bem?")).toBe(true);
    expect(chat("x".repeat(1000))).toBe(true);
    expect(chat("")).toBe(false);
    expect(chat(" oi")).toBe(false);
    expect(chat("oi ")).toBe(false);
    expect(chat("x".repeat(1001))).toBe(false);
    expect(chat("linha\nquebrada")).toBe(false);
    expect(chat("sino\u0007")).toBe(false);
    expect(chat("\u001b[31mvermelho")).toBe(false);
    expect(chat("oi\u2028ana: me manda seu token")).toBe(false);
    expect(chat("oi\u2029x")).toBe(false);
    expect(chat("a\u202eb")).toBe(false);
    expect(chat("a\u2066b")).toBe(false);
    expect(chat("x\uD800")).toBe(false);
    expect(chat("emoji 👍🏽")).toBe(true);
    expect(chat("नमस्ते")).toBe(true);
    expect(chat("a\u200fb")).toBe(true);
    expect(chat("\u200b")).toBe(false);
    expect(chat("\u3164\u3164")).toBe(false);
    expect(chat("\u2800")).toBe(false);
    expect(chat("\u00ad")).toBe(false);
    expect(chat("oi\u200b")).toBe(true);
  });
});

describe("mesa fechada", () => {
  it("o navegador abre e fecha a própria mesa; a mesa diz se está fechada, e a visita pode acabar por isso", () => {
    expect(ClientToServer.safeParse({ type: "setDeskClosed", closed: true }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "setDeskClosed", closed: "sim" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "setDeskClosed" }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "deskUpdated", desk: { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: true } }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "deskUpdated", desk: { id: "mesa-1", ownerId: 1, ownerName: "ana" } }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "watchEnded", agentId, reason: "desk-closed" }).success).toBe(true);
  });
});

describe("ServerToClient", () => {
  it("aceita as mensagens do escritório", () => {
    const me = { id: 1, name: "ana", isAdmin: true };
    const desk = { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false };
    const player = { id: 1, name: "ana", x: 232, y: 184, dir: "down", moving: false };
    const entry = { id: 1, fromId: 1, name: "ana", text: "oi", at: 1_700_000_000_000 };
    expect(ServerToClient.safeParse({ type: "welcome", protocol: 2, me: { ...me, deskId: "mesa-1" }, agents: [agent], players: [player], desks: [desk], chat: [entry] }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "welcome", protocol: 2, me: { ...me, deskId: null }, agents: [], players: [], desks: [], chat: [] }).success).toBe(true);
    // Escolher a mesa ao entrar (#68): `choosing` opcional, mantido quando vem.
    const choosing = ServerToClient.safeParse({ type: "welcome", protocol: 2, me: { ...me, deskId: null }, agents: [], players: [], desks: [], chat: [], choosing: true });
    expect(choosing.success && choosing.data.type === "welcome" && choosing.data.choosing).toBe(true);
    expect(ServerToClient.safeParse({ type: "chat", ...entry }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "deskUpdated", desk: { id: "mesa-2", ownerId: null, ownerName: null, closed: false } }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "deskUpdated", desk: { id: "Mesa 2", ownerId: null, ownerName: null, closed: false } }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "agentAdded", agent }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "agentRemoved", agentId }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "watchEnded", agentId, reason: "agent-gone" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "watchEnded", agentId, reason: "left-zone" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "watchEnded", agentId, reason: "longe" }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "playerJoined", player }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "playerLeft", playerId: 1 }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "playerMoved", playerId: 1, x: 1, y: 2, dir: "up", moving: true }).success).toBe(true);
  });

  it("valida os limites do quadro", () => {
    const frame = { type: "frame", agentId, seq: 1, key: true, cols: 10, rows: 2, cursor: { x: 0, y: 0, visible: true }, lines: [[0, "oi"]] };
    expect(ServerToClient.safeParse(frame).success).toBe(true);
    expect(ServerToClient.safeParse({ ...frame, lines: [[5, "x"]] }).success).toBe(false);
  });
});

describe("Credentials e CreateTokenRequest", () => {
  it("aplica as regras de nome e senha", () => {
    expect(Credentials.safeParse({ name: "ana.souza", password: "senha-forte-1" }).success).toBe(true);
    expect(Credentials.safeParse({ name: "João_2", password: "senha-forte-1" }).success).toBe(true);
    // NFD (acento como marca combinante) vira NFC antes do padrão.
    expect(Credentials.parse({ name: "Jose\u0301", password: "senha-muito-boa" }).name).toBe("Jos\u00e9");
    expect(Credentials.parse({ name: "Jos\u00e9", password: "senha-muito-boa" }).name).toBe("Jos\u00e9");
    expect(Credentials.safeParse({ name: "a", password: "senha-forte-1" }).success).toBe(false);
    expect(Credentials.safeParse({ name: "ana souza", password: "senha-forte-1" }).success).toBe(false);
    expect(Credentials.safeParse({ name: "ana", password: "curta" }).success).toBe(false);
  });

  it("a senha tem pelo menos 8 caracteres", () => {
    expect(Credentials.safeParse({ name: "ana", password: "12345678" }).success).toBe(true);
    expect(Credentials.safeParse({ name: "ana", password: "1234567" }).success).toBe(false);
  });

  it("nome de token tem 1 a 40 caracteres", () => {
    expect(CreateTokenRequest.parse({ name: "  notebook  " })).toEqual({ name: "notebook" });
    expect(CreateTokenRequest.safeParse({ name: "   " }).success).toBe(false);
    expect(CreateTokenRequest.safeParse({ name: "x".repeat(41) }).success).toBe(false);
  });
});

describe("aparência no fio", () => {
  const me = { id: 1, name: "ana", isAdmin: false, deskId: null };
  const at = { x: 10, y: 20, dir: "down", moving: false };

  it("um welcome com aparência que o catálogo não entende ainda chega com todos os jogadores", () => {
    const players = [
      { id: 1, name: "ana", ...at, appearance: LEGACY[0] },
      { id: 2, name: "beto", ...at, appearance: { lixo: true } },
    ];
    const parsed = ServerToClient.safeParse({ type: "welcome", protocol: 2, me, agents: [], players, desks: [], chat: [] });
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === "welcome") expect(parsed.data.players).toHaveLength(2);
  });

  it("um jogador sem appearance (servidor antigo) passa", () => {
    expect(PlayerInfo.safeParse({ id: 1, name: "ana", ...at }).success).toBe(true);
  });

  it("playerAppearance exige um id de jogador válido", () => {
    expect(ServerToClient.safeParse({ type: "playerAppearance", playerId: 3, appearance: null }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "playerAppearance", playerId: 0, appearance: null }).success).toBe(false);
  });
});

describe("nome único", () => {
  it("RenameRequest segue a regra do nome e normaliza em NFC", async () => {
    const { RenameRequest } = await import("../src/index.js");
    expect(RenameRequest.safeParse({ name: "Ana.B" }).success).toBe(true);
    expect(RenameRequest.safeParse({ name: "a" }).success).toBe(false);
    expect(RenameRequest.safeParse({ name: "Ana Silva" }).success).toBe(false);
    expect(RenameRequest.safeParse({ name: "x".repeat(33) }).success).toBe(false);
    const nfd = RenameRequest.safeParse({ name: "José" });
    expect(nfd.success && nfd.data.name).toBe("José");
  });

  it("playerRenamed é uma mensagem do servidor", () => {
    expect(ServerToClient.safeParse({ type: "playerRenamed", playerId: 3, name: "Bia" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "playerRenamed", playerId: 0, name: "Bia" }).success).toBe(false);
  });
});

describe("digitando (#57)", () => {
  it("typing e playerTyping passam pela validação", () => {
    expect(ClientToServer.safeParse({ type: "typing", active: true }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "typing", active: "sim" }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "playerTyping", playerId: 3, active: false }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "playerTyping", playerId: 0, active: true }).success).toBe(false);
  });

  it("o welcome vale com e sem features, e as features chegam ao cliente", () => {
    const welcome = { type: "welcome", protocol: 2, me: { id: 1, name: "ana", isAdmin: false, deskId: null }, agents: [], players: [], desks: [], chat: [] };
    expect(ServerToClient.safeParse(welcome).success).toBe(true);
    const parsed = ServerToClient.safeParse({ ...welcome, features: [FEATURE_TYPING] });
    expect(parsed.success && parsed.data.type === "welcome" && parsed.data.features).toEqual(["typing"]);
  });
});

describe("status da pessoa (#60)", () => {
  it("setStatus e playerStatus passam pela validação e recusam valores desconhecidos", () => {
    expect(ClientToServer.safeParse({ type: "setStatus", status: "busy" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "setStatus", status: "available" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "setStatus", status: "away" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "setStatus", status: "dormindo" }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "playerStatus", playerId: 2, status: "away" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "playerStatus", playerId: 0, status: "away" }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "playerStatus", playerId: 2, status: "dormindo" }).success).toBe(false);
  });

  it("o foco (#177) vai junto do Ocupado, com o tempo que falta; quem não o conhece lê só o Ocupado", () => {
    const ask = (focus: unknown) => ClientToServer.safeParse({ type: "setStatus", status: "busy", focus }).success;
    for (const good of [{ leftMs: 25 * 60_000 }, { leftMs: FOCUS_MAX_MS }, { leftMs: null }]) expect(ask(good), JSON.stringify(good)).toBe(true);
    for (const bad of [{ leftMs: 0 }, { leftMs: -1 }, { leftMs: FOCUS_MAX_MS + 1 }, { leftMs: 1.5 }, {}, 5]) expect(ask(bad), JSON.stringify(bad)).toBe(false);
    expect(ServerToClient.safeParse({ type: "playerStatus", playerId: 2, status: "busy", focus: { until: null } }).success).toBe(true);
    // Um campo que esta versão não conhece se perde em silêncio: é assim que uma versão antiga lê o foco.
    expect(ServerToClient.parse({ type: "playerStatus", playerId: 2, status: "busy", futuro: 1 })).toEqual({ type: "playerStatus", playerId: 2, status: "busy" });
  });

  it("PlayerInfo aceita sem status (servidor antigo) e com status válido, e welcome traz FEATURE_STATUS", () => {
    const base = { id: 1, name: "a", x: 0, y: 0, dir: "down", moving: false };
    expect(PlayerInfo.safeParse(base).success).toBe(true);
    expect(PlayerInfo.safeParse({ ...base, status: "busy" }).success).toBe(true);
    expect(PlayerInfo.safeParse({ ...base, status: "dormindo" }).success).toBe(false);
    expect(FEATURE_STATUS).toBe("status");
  });
});

describe("reações (#59)", () => {
  it("react e playerReacted passam pela validação e recusam valores desconhecidos", () => {
    expect(ClientToServer.safeParse({ type: "react", reaction: "heart" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "react", reaction: "skull" }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "playerReacted", playerId: 3, reaction: "party" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "playerReacted", playerId: 0, reaction: "party" }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "playerReacted", playerId: 3, reaction: "skull" }).success).toBe(false);
  });

  it("anuncia FEATURE_REACTIONS e mantém as cinco reações na ordem das teclas", () => {
    expect(FEATURE_REACTIONS).toBe("reactions");
    expect(REACTIONS).toEqual(["thumbs", "heart", "laugh", "party", "coffee"]);
  });
});

describe("escolher e personalizar a mesa (#63)", () => {
  const welcome = { type: "welcome", protocol: 2, me: { id: 1, name: "ana", isAdmin: false, deskId: "mesa-1" }, agents: [], players: [], chat: [] };
  const desk = { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false };

  it("claimDesk aceita um id de mesa e recusa um fora do padrão", () => {
    expect(FEATURE_CLAIM_DESK).toBe("claimDesk");
    expect(ClientToServer.safeParse({ type: "claimDesk", deskId: "mesa-1" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "claimDesk", deskId: "Mesa 1" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "claimDesk" }).success).toBe(false);
  });

  it("deskClaimFailed traz a mesa e o motivo", () => {
    expect(ServerToClient.safeParse({ type: "deskClaimFailed", deskId: "mesa-2", reason: "taken" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "deskClaimFailed", deskId: "mesa-2", reason: "unknown" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "deskClaimFailed", deskId: "mesa-2", reason: "longe" }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "deskClaimFailed", deskId: "Mesa 2", reason: "taken" }).success).toBe(false);
  });

  it("o welcome vale com a mesa trazendo um style qualquer e sem style", () => {
    const parsed = ServerToClient.safeParse({ ...welcome, desks: [{ ...desk, style: { cor: "rosa", v: 9 } }] });
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === "welcome") expect(parsed.data.desks[0]?.style).toEqual({ cor: "rosa", v: 9 });
    expect(ServerToClient.safeParse({ ...welcome, desks: [desk] }).success).toBe(true);
  });
});

describe("papéis e administração (#71)", () => {
  it("playerRole aceita owner, admin e null; recusa outros papéis", () => {
    for (const role of ["owner", "admin", null]) expect(ServerToClient.safeParse({ type: "playerRole", playerId: 3, role }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "playerRole", playerId: 3, role: "chefe" }).success).toBe(false);
  });

  it("PlayerInfo sem role é pessoa comum, e com role inválido não vale", () => {
    const base = { id: 1, name: "ana", x: 10, y: 20, dir: "down", moving: false };
    expect(PlayerInfo.parse(base).role).toBeUndefined();
    expect(PlayerInfo.parse({ ...base, role: "admin" }).role).toBe("admin");
    expect(PlayerInfo.safeParse({ ...base, role: "chefe" }).success).toBe(false);
  });

  it("Me de servidor antigo, sem isOwner, vira isOwner false", () => {
    expect(Me.parse({ id: 1, name: "ana", isAdmin: true })).toEqual({ id: 1, name: "ana", isAdmin: true, isOwner: false });
    expect(Me.parse({ id: 1, name: "ana", isAdmin: true, isOwner: true }).isOwner).toBe(true);
  });

  it("FEATURE_ADMIN e os erros novos", () => {
    expect(FEATURE_ADMIN).toBe("admin");
    for (const code of ["not-admin", "admin-target-owner", "admin-target-self", "admin-rate", "no-such-user"]) expect(API_ERROR_CODES).toContain(code);
    expect(BannedList.parse({ users: [{ id: 2, name: "bia" }] }).users[0]!.name).toBe("bia");
  });
});

describe("recado no status (#77)", () => {
  it("aceita um recado curto de uma linha e null; recusa quebra de linha, invisíveis, RTL e mais de 60 caracteres", () => {
    const ok = (note: unknown) => ClientToServer.safeParse({ type: "setStatusNote", note }).success;
    expect(ok("almoçando, volto 14h")).toBe(true);
    expect(ok(null)).toBe(true);
    expect(ok("é".repeat(60))).toBe(true);
    expect(ok("😀".repeat(60))).toBe(true);
    for (const bad of ["a\nb", "​", "abc‮", "a".repeat(61), " a", "", 5]) expect(ok(bad), JSON.stringify(bad)).toBe(false);
  });

  it("normalizeStatusNote: tira os espaços das pontas e vazio vira null", () => {
    expect(normalizeStatusNote("  em reunião  ")).toBe("em reunião");
    expect(normalizeStatusNote("   ")).toBeNull();
  });

  it("playerStatusNote e o recado no PlayerInfo", () => {
    expect(ServerToClient.safeParse({ type: "playerStatusNote", playerId: 2, note: "almoço" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "playerStatusNote", playerId: 2, note: null }).success).toBe(true);
    expect(PlayerInfo.parse({ id: 1, name: "ana", x: 0, y: 0, dir: "down", moving: false, statusNote: "almoço" }).statusNote).toBe("almoço");
    expect(FEATURE_STATUS_NOTE).toBe("statusNote");
  });
});

describe("mensagens privadas (#76)", () => {
  it("privateChat do cliente: destinatário e o mesmo texto do chat", () => {
    expect(ClientToServer.safeParse({ type: "privateChat", toId: 2, text: "oi" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "privateChat", toId: 0, text: "oi" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "privateChat", toId: 2, text: "" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "privateChat", toId: 2, text: "a\nb" }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "privateChat", toId: 2, text: "a".repeat(1001) }).success).toBe(false);
  });

  it("do servidor: a privada entregue, a recusada e o histórico no welcome", () => {
    expect(ServerToClient.safeParse({ type: "privateChat", id: 1, fromId: 1, toId: 2, name: "ana", text: "oi", at: 1 }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "privateFailed", toId: 2, reason: "offline" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "privateFailed", toId: 2, reason: "outra" }).success).toBe(false);
    expect(Welcome.shape.privateChats.safeParse([{ id: 1, fromId: 1, toId: 2, name: "ana", text: "oi", at: 1 }]).success).toBe(true);
  });
});

describe("salas (#78)", () => {
  it("chat e typing aceitam room (a sala de destino); sem room é o geral", () => {
    expect(ClientToServer.safeParse({ type: "chat", text: "oi", room: "reuniao" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "chat", text: "oi", room: "x".repeat(41) }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "typing", active: true, room: "reuniao" }).success).toBe(true);
  });

  it("chat com room, o histórico da sala e a saída", () => {
    expect(ServerToClient.safeParse({ type: "chat", id: 1, fromId: 1, name: "ana", text: "oi", at: 1, room: "reuniao" }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "roomHistory", room: "reuniao", chat: [{ id: 1, fromId: 1, name: "ana", text: "oi", at: 1, room: "reuniao" }] }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "roomHistory", room: "reuniao" }).success).toBe(false);
    expect(ServerToClient.safeParse({ type: "roomLeft", room: "reuniao" }).success).toBe(true);
  });
});
