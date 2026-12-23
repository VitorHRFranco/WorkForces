import { FEATURE_DESK_BUBBLE } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { World } from "../src/realtime/world.js";
import { clientSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { createUser, officeMap } from "./helpers/setup.js";

const ana = { id: 1, name: "ana" };
const bia = { id: 2, name: "bia" };
const INSIDE = { x: 72, y: 198 };
const OUTSIDE = { x: 96, y: 240 };
const step = (world: World, id: number, to: { x: number; y: number }) => world.move(id, to.x, to.y, "up", true);

/** ana é dona da mesa-1; as duas estão fora dela. */
function office(closed: boolean): World {
  const world = new World(officeMap(), new Map([["mesa-1", ana]]), closed ? new Set([1]) : new Set());
  world.join(ana, null);
  world.join(bia, null);
  step(world, 1, OUTSIDE);
  step(world, 2, OUTSIDE);
  return world;
}

describe("World: a mesa fechada (#109)", () => {
  it("quem é de fora não entra: fica onde estava, parado", () => {
    const world = office(true);
    expect(step(world, 2, INSIDE)).toMatchObject({ refused: true, player: { ...OUTSIDE, moving: false } });
    expect(world.position(2)).toEqual(OUTSIDE);
  });
  it("a dona entra", () => {
    expect(step(office(true), 1, INSIDE)).toMatchObject({ refused: false, player: INSIDE });
  });
  it("quem já estava dentro continua; quem sai só volta quando abrir", () => {
    const world = office(false);
    step(world, 2, INSIDE);
    world.setClosed(ana, true);
    expect(step(world, 2, { x: 100, y: 220 })?.refused).toBe(false);
    expect(step(world, 2, OUTSIDE)?.refused).toBe(false);
    expect(step(world, 2, INSIDE)?.refused).toBe(true);
    world.setClosed(ana, false);
    expect(step(world, 2, INSIDE)?.refused).toBe(false);
  });
  it("quem cai de dentro volta na entrada; a dona volta na mesa", () => {
    const world = office(false);
    step(world, 1, INSIDE);
    step(world, 2, INSIDE);
    world.setClosed(ana, true);
    world.leave(1);
    world.leave(2);
    expect(world.join(bia, null)).toMatchObject(world.map.spawn);
    expect(world.join(ana, null)).toMatchObject(INSIDE);
  });
  it("a voz: dentro se ouve; a 1 px da borda, nada, nos dois sentidos", () => {
    const world = office(false);
    const caio = { id: 3, name: "caio" };
    world.join(caio, null);
    step(world, 1, INSIDE);
    step(world, 2, { x: 96, y: 231 });
    step(world, 3, { x: 96, y: 233 });
    expect([world.canHear(2, 3), world.canHear(3, 2)]).toEqual([true, true]);
    world.setClosed(ana, true);
    expect([world.canHear(1, 2), world.canHear(2, 1)]).toEqual([true, true]);
    expect([world.canHear(2, 3), world.canHear(3, 2)]).toEqual([false, false]);
  });
});

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

describe("pelo socket (#109)", () => {
  it("a recusa volta a quem andou e aos outros, com a posição boa", async () => {
    const server = await startLiveServer();
    servers.push(server);
    const enter = async (name: string): Promise<{ id: number; tab: TestSocket; deskId: string; features: string[] }> => {
      const user = await createUser(server.accounts, name);
      const tab = clientSocket(server, server.accounts.sessions.create(user.id));
      const welcome = (await tab.waitFor((m) => m.type === "welcome", "welcome")) as unknown as { me: { deskId: string }; features: string[] };
      return { id: user.id, tab, deskId: welcome.me.deskId, features: welcome.features };
    };
    const a = await enter("ana");
    const b = await enter("bia");
    expect(a.features).toContain(FEATURE_DESK_BUBBLE);
    const { zone } = officeMap().desks.find((desk) => desk.id === a.deskId)!;
    const outside = { x: zone.x + 60, y: zone.y + zone.height + 8 };
    a.tab.send({ type: "setDeskClosed", closed: true });
    await b.tab.waitFor((m) => m.type === "deskUpdated" && (m.desk as { closed: boolean }).closed, "fechada");
    b.tab.send({ type: "move", ...outside, dir: "up", moving: true });
    b.tab.send({ type: "move", x: zone.x + 60, y: zone.y + zone.height - 4, dir: "up", moving: true });
    const back = (m: Record<string, unknown>) => m.type === "playerMoved" && m.playerId === b.id && m.moving === false;
    expect(await b.tab.waitFor(back, "a recusa para bia")).toMatchObject(outside);
    expect(await a.tab.waitFor(back, "a recusa para ana")).toMatchObject(outside);
  });
});
