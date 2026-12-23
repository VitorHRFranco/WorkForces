import { afterEach, describe, expect, it } from "vitest";
import { clientSocket, startLiveServer, type LiveServer } from "./helpers/live.js";
import { createUser } from "./helpers/setup.js";
import { sleep } from "./helpers/wait.js";

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

async function setup() {
  const server = await startLiveServer();
  servers.push(server);
  const session = async (name: string) => server.accounts.sessions.create((await createUser(server.accounts, name)).id);
  const tab = async (sessionId: string) => {
    const socket = clientSocket(server, sessionId);
    await socket.waitFor((m) => m.type === "welcome", "welcome");
    return socket;
  };
  return { server, session, tab };
}

describe("recado no status (#77)", () => {
  it("o recado vai a todos (inclusive a quem escreveu) e vem no welcome de quem chega", async () => {
    const { server, session, tab } = await setup();
    const ana = await tab(await session("ana"));
    const bia = await tab(await session("bia"));
    expect((ana.messages[0]!.features as string[])).toContain("statusNote");
    ana.send({ type: "setStatus", status: "away" });
    ana.send({ type: "setStatusNote", note: "almoçando, volto 14h" });
    await bia.waitFor((m) => m.type === "playerStatusNote" && m.note === "almoçando, volto 14h", "bia vê o recado");
    await ana.waitFor((m) => m.type === "playerStatusNote", "ana vê o próprio recado");
    const caio = await tab(await session("caio"));
    const welcome = caio.messages.find((m) => m.type === "welcome")!;
    const anaId = server.accounts.users.byNameIncludingDisabled("ana")!.id;
    expect((welcome.players as { id: number; statusNote?: string }[]).find((p) => p.id === anaId)!.statusNote).toBe("almoçando, volto 14h");
    ana.send({ type: "setStatusNote", note: null });
    await bia.waitFor((m) => m.type === "playerStatusNote" && m.note === null, "recado apagado");
  });

  it("sair do escritório apaga o recado", async () => {
    const { server, session, tab } = await setup();
    const anaSession = await session("ana");
    const ana = await tab(anaSession);
    const bia = await tab(await session("bia"));
    ana.send({ type: "setStatusNote", note: "volto já" });
    await ana.waitFor((m) => m.type === "playerStatusNote", "recado");
    const anaId = server.accounts.users.byNameIncludingDisabled("ana")!.id;
    ana.ws.close();
    // Só reconecta depois que o servidor tirou ana do mapa (senão a aba nova substituiria a antiga, com o recado).
    await bia.waitFor((m) => m.type === "playerLeft" && m.playerId === anaId, "ana saiu");
    const back = await tab(anaSession);
    const welcome = back.messages.find((m) => m.type === "welcome")!;
    expect((welcome.players as { id: number; statusNote?: string }[]).find((p) => p.id === anaId)!.statusNote).toBeUndefined();
  });

  it.each([["quebra de linha", "a\nb"], ["só invisível", "\u200b"], ["RTL override", "abc\u202e"], ["500 caracteres", "a".repeat(500)]])(
    "recado inválido (%s) derruba com 4000",
    async (_case, note) => {
      const { session, tab } = await setup();
      const ana = await tab(await session("ana"));
      ana.send({ type: "setStatusNote", note });
      expect(await ana.closed).toBe(4000);
    },
  );

  it("rajada de recados: só os do limite chegam, sem derrubar", async () => {
    const { session, tab } = await setup();
    const ana = await tab(await session("ana"));
    const bia = await tab(await session("bia"));
    ana.send({ type: "setStatus", status: "away" });
    for (const note of ["um", "dois", "três"]) ana.send({ type: "setStatusNote", note });
    await sleep(300);
    expect(bia.messages.filter((m) => m.type === "playerStatusNote").map((m) => m.note)).toEqual(["um", "dois"]);
    expect(ana.ws.readyState).toBe(ana.ws.OPEN);
  });

  it("em Disponível, só quem escreveu recebe o recado; em Ausente ele aparece e, na volta, some (#105)", async () => {
    const { server, session, tab } = await setup();
    const anaSession = await session("ana");
    const ana = await tab(anaSession);
    const bia = await tab(await session("bia"));
    const anaId = server.accounts.users.byNameIncludingDisabled("ana")!.id;
    const notes = () => bia.messages.filter((m) => m.type === "playerStatusNote").map((m) => m.note);
    const noteOfAna = (socket: typeof ana) =>
      (socket.messages.find((m) => m.type === "welcome")!.players as { id: number; statusNote?: string }[]).find((p) => p.id === anaId)!.statusNote;
    ana.send({ type: "setStatusNote", note: "volto 14h" });
    await ana.waitFor((m) => m.type === "playerStatusNote" && m.note === "volto 14h", "eco para ana");
    await sleep(100);
    expect(notes()).toEqual([]);
    expect(noteOfAna(await tab(await session("caio")))).toBeUndefined();
    ana.send({ type: "setStatus", status: "away" });
    await bia.waitFor((m) => m.type === "playerStatusNote" && m.note === "volto 14h", "aparece em Ausente");
    ana.send({ type: "setStatus", status: "available" });
    await bia.waitFor((m) => m.type === "playerStatusNote" && m.note === null, "some em Disponível");
    expect(notes()).toEqual(["volto 14h", null]);
    // Outra aba dela, em Disponível: o próprio recado guardado vem.
    expect(noteOfAna(await tab(anaSession))).toBe("volto 14h");
  });

  it("o recado guardado volta na próxima ausência, sem escrever de novo (#105)", async () => {
    const { session, tab } = await setup();
    const ana = await tab(await session("ana"));
    const bia = await tab(await session("bia"));
    ana.send({ type: "setStatusNote", note: "em reunião" });
    ana.send({ type: "setStatus", status: "busy" });
    await bia.waitFor((m) => m.type === "playerStatusNote" && m.note === "em reunião", "Ocupado");
    ana.send({ type: "setStatus", status: "available" });
    await bia.waitFor((m) => m.type === "playerStatusNote" && m.note === null, "Disponível");
    await sleep(1100); // o limite é de 2 status por segundo
    ana.send({ type: "setStatus", status: "away" });
    await sleep(200);
    expect(bia.messages.filter((m) => m.type === "playerStatusNote").map((m) => m.note)).toEqual(["em reunião", null, "em reunião"]);
  });
});
