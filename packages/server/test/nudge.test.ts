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
  const person = async (name: string) => {
    const user = await createUser(server.accounts, name);
    const sessionId = server.accounts.sessions.create(user.id);
    const enter = async () => {
      const socket = clientSocket(server, sessionId);
      await socket.waitFor((m) => m.type === "welcome", "welcome");
      return socket;
    };
    return { id: user.id, enter, socket: await enter() };
  };
  return { ana: await person("ana"), bia: await person("bia"), caio: await person("caio") };
}
type Socket = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["ana"]["enter"]>>;
const results = (socket: Socket) => socket.messages.filter((m) => m.type === "nudgeResult").map((m) => m.result);
const nudges = (socket: Socket) => socket.messages.filter((m) => m.type === "nudged");
async function nudge(socket: Socket, toId: number): Promise<unknown> {
  const before = results(socket).length;
  socket.send({ type: "nudge", toId });
  await socket.waitFor(() => results(socket).length > before, "resultado do cutucar");
  return results(socket).at(-1);
}

describe("cutucar (#107)", () => {
  it("chega a quem está Disponível ou Ausente, com o nome de quem cutucou, e a mais ninguém", async () => {
    const { ana, bia, caio } = await setup();
    expect(ana.socket.messages[0]!.features).toContain("nudge");
    expect(await nudge(ana.socket, bia.id)).toBe("sent");
    bia.socket.send({ type: "setStatus", status: "away" });
    await ana.socket.waitFor((m) => m.type === "playerStatus" && m.status === "away", "bia ausente");
    expect(await nudge(caio.socket, bia.id)).toBe("sent");
    await bia.socket.waitFor(() => nudges(bia.socket).length === 2, "as duas chegam");
    expect(nudges(bia.socket)).toEqual([
      { type: "nudged", fromId: ana.id, name: "ana" },
      { type: "nudged", fromId: caio.id, name: "caio" },
    ]);
    expect(nudges(ana.socket)).toEqual([]);
    expect(nudges(caio.socket)).toEqual([]);
  });

  it("quem está Ocupado não recebe; a recusa não gasta o intervalo", async () => {
    const { ana, bia } = await setup();
    bia.socket.send({ type: "setStatus", status: "busy" });
    await ana.socket.waitFor((m) => m.type === "playerStatus" && m.status === "busy", "bia ocupada");
    expect(await nudge(ana.socket, bia.id)).toBe("busy");
    expect(nudges(bia.socket)).toEqual([]);
    bia.socket.send({ type: "setStatus", status: "available" });
    await ana.socket.waitFor((m) => m.type === "playerStatus" && m.status === "available", "bia de volta");
    expect(await nudge(ana.socket, bia.id)).toBe("sent");
  });

  it("de novo em menos de 30 s: tooSoon, também depois de reconectar; outra pessoa pode", async () => {
    const { ana, bia, caio } = await setup();
    expect(await nudge(ana.socket, bia.id)).toBe("sent");
    expect(await nudge(ana.socket, bia.id)).toBe("tooSoon");
    const again = await ana.enter();
    await sleep(1_100); // o limite geral é de 2 pedidos por segundo
    expect(await nudge(again, bia.id)).toBe("tooSoon");
    expect(await nudge(caio.socket, bia.id)).toBe("sent");
    expect(nudges(bia.socket)).toHaveLength(2);
  });

  it("a si mesmo ou a quem saiu: offline", async () => {
    const { ana, bia } = await setup();
    expect(await nudge(ana.socket, ana.id)).toBe("offline");
    bia.socket.ws.close();
    await ana.socket.waitFor((m) => m.type === "playerLeft" && m.playerId === bia.id, "bia saiu");
    expect(await nudge(ana.socket, bia.id)).toBe("offline");
  });

  it("uma rajada não derruba a conexão", async () => {
    const { ana, bia } = await setup();
    for (let i = 0; i < 6; i++) ana.socket.send({ type: "nudge", toId: bia.id });
    await sleep(300);
    expect(results(ana.socket)).toEqual(["sent", "tooSoon"]);
    expect(ana.socket.ws.readyState).toBe(ana.socket.ws.OPEN);
  });
});
