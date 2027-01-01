import { afterEach, describe, expect, it } from "vitest";
import { clientSocket, startLiveServer, type LiveServer } from "./helpers/live.js";
import { createUser } from "./helpers/setup.js";

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

const MIN = 60_000;

async function setup() {
  const clock = { now: 1_800_000_000_000 };
  const server = await startLiveServer({ now: () => clock.now });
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
  return { clock, person, ana: await person("ana"), bia: await person("bia") };
}

describe("modo foco (#177)", () => {
  it("os colegas recebem Ocupado com o horário do fim, pelo relógio do servidor; quem chega depois também", async () => {
    const { clock, person, ana, bia } = await setup();
    bia.socket.send({ type: "setStatus", status: "busy", focus: { leftMs: 25 * MIN } });
    const told = await ana.socket.waitFor((m) => m.type === "playerStatus", "bia em foco");
    expect(told).toEqual({ type: "playerStatus", playerId: bia.id, status: "busy", focus: { until: clock.now + 25 * MIN } });
    const caio = await person("caio");
    const players = caio.socket.messages[0]!.players as { id: number }[];
    expect(players.find((player) => player.id === bia.id)).toMatchObject({ status: "busy", focus: { until: clock.now + 25 * MIN } });
    bia.socket.send({ type: "setStatus", status: "available" });
    expect(await ana.socket.waitFor((m) => m.type === "playerStatus" && m.status === "available", "bia de volta")).toEqual({ type: "playerStatus", playerId: bia.id, status: "available" });
  });

  it("continua barrando cutucada, como o Ocupado", async () => {
    const { ana, bia } = await setup();
    bia.socket.send({ type: "setStatus", status: "busy", focus: { leftMs: null } });
    await ana.socket.waitFor((m) => m.type === "playerStatus", "bia em foco");
    ana.socket.send({ type: "nudge", toId: bia.id });
    expect(await ana.socket.waitFor((m) => m.type === "nudgeResult", "resultado")).toMatchObject({ result: "busy" });
    expect(bia.socket.messages.some((m) => m.type === "nudged")).toBe(false);
  });
});
