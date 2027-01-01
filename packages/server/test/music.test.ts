import { FEATURE_MUSIC, LOUNGE_TRACKS, MUSIC_GAP_MS, MUSIC_LEAVE_PX } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { loadMap } from "../src/map/load-map.js";
import { LoungeMusic } from "../src/realtime/music.js";
import { clientSocket, pickerSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { REPO_MAP, createUser } from "./helpers/setup.js";

const [first, second] = LOUNGE_TRACKS;
const last = LOUNGE_TRACKS.at(-1)!;

describe("a música do lounge no servidor (#125)", () => {
  function open() {
    const clock = { now: 1_800_000_000_000 };
    return { clock, music: new LoungeMusic(() => clock.now) };
  }

  it("começa na primeira e anda sozinha, com ou sem gente no lounge", () => {
    const { clock, music } = open();
    expect(music.state()).toEqual({ track: first!.id, at: 0 });
    clock.now += 60_000;
    expect(music.state()).toEqual({ track: first!.id, at: 60 });
    clock.now += (first!.seconds - 60) * 1000 + 2_000;
    expect(music.state().track).toBe(second!.id);
    expect(music.state().at).toBeCloseTo(2, 3);
  });

  it("passar vai para o começo da outra; antes da primeira vem a última", () => {
    const { clock, music } = open();
    clock.now += 60_000;
    expect(music.skip("next", first!.id)).toEqual({ track: second!.id, at: 0 });
    clock.now += MUSIC_GAP_MS;
    expect(music.skip("previous", second!.id)).toEqual({ track: first!.id, at: 0 });
    clock.now += MUSIC_GAP_MS;
    expect(music.skip("previous", first!.id)).toEqual({ track: last.id, at: 0 });
  });

  it("dois cliques juntos passam uma faixa só, também de quem ainda via a anterior", () => {
    const { clock, music } = open();
    expect(music.skip("next", first!.id)).not.toBeNull();
    expect(music.skip("next", first!.id)).toBeNull();
    expect(music.skip("next", second!.id)).toBeNull();
    clock.now += MUSIC_GAP_MS;
    expect(music.skip("next", first!.id)).toBeNull();
    expect(music.state()).toEqual({ track: second!.id, at: MUSIC_GAP_MS / 1000 });
  });

  it("se o relógio do computador voltar uma hora, a música continua e ainda dá para passar", () => {
    const { clock, music } = open();
    clock.now += 60_000;
    expect(music.skip("next", first!.id)).not.toBeNull();
    clock.now -= 3_600_000;
    expect(music.state()).toEqual({ track: second!.id, at: 0 });
    clock.now += 10_000;
    expect(music.state()).toEqual({ track: second!.id, at: 10 });
    expect(music.skip("next", second!.id)).not.toBeNull();
  });
});

describe("passar a faixa em tempo real (#125)", () => {
  const servers: LiveServer[] = [];
  afterEach(async () => {
    for (const server of servers.splice(0)) await server.app.close();
  });
  const area = loadMap(REPO_MAP, null).map.music[0]!;
  const lounge = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const changes = (socket: TestSocket) => socket.messages.filter((message) => message.type === "musicChanged");

  async function office() {
    const clock = { now: 1_800_000_000_000 };
    const server = await startLiveServer({ now: () => clock.now, config: { mapFile: REPO_MAP } });
    servers.push(server);
    const session = async (name: string) => server.accounts.sessions.create((await createUser(server.accounts, name)).id);
    const enter = async (name: string) => {
      const socket = clientSocket(server, await session(name));
      const welcome = await socket.waitFor((message) => message.type === "welcome", "welcome");
      return { socket, welcome };
    };
    return { server, clock, session, enter };
  }
  const walk = (socket: TestSocket, at: { x: number; y: number }) => socket.send({ type: "move", ...at, dir: "down", moving: false });
  const skip = (socket: TestSocket, from = first!.id) => socket.send({ type: "musicSkip", to: "next", from });
  /** Tudo o que a pessoa mandou antes já foi tratado. */
  const settle = async (socket: TestSocket) => {
    const before = socket.messages.filter((message) => message.type === "chat").length;
    socket.send({ type: "chat", text: "ok" });
    await socket.waitFor(() => socket.messages.filter((message) => message.type === "chat").length > before, "chat");
  };

  it("quem está no lounge passa, e muda para todos, de dentro ou de fora dele; quem entra depois já a recebe", async () => {
    const { clock, enter } = await office();
    const ana = await enter("ana");
    const bia = await enter("bia");
    expect(ana.welcome.features).toContain(FEATURE_MUSIC);
    expect(ana.welcome.music).toEqual({ track: first!.id, at: 0 });
    walk(ana.socket, lounge);
    skip(ana.socket);
    await bia.socket.waitFor(() => changes(bia.socket).length === 1, "musicChanged");
    await ana.socket.waitFor(() => changes(ana.socket).length === 1, "musicChanged");
    expect(changes(bia.socket)).toEqual([{ type: "musicChanged", track: second!.id, at: 0 }]);
    clock.now += 5_000;
    expect((await enter("caio")).welcome.music).toEqual({ track: second!.id, at: 5 });
  });

  it("de fora do lounge, no modo Ocupado ou ainda escolhendo a mesa, o pedido não vale", async () => {
    const { server, session, enter } = await office();
    const { socket } = await enter("ana");
    skip(socket);
    walk(socket, { x: area.x - MUSIC_LEAVE_PX - 1, y: lounge.y });
    skip(socket);
    socket.send({ type: "setStatus", status: "busy" });
    walk(socket, lounge);
    skip(socket);
    await settle(socket);
    const choosing = pickerSocket(server, await session("bia"));
    await choosing.waitFor((message) => message.type === "welcome", "welcome");
    skip(choosing);
    socket.send({ type: "setStatus", status: "available" });
    await settle(socket);
    expect(changes(socket)).toEqual([]);
    // Na folga de quem está saindo, a música ainda toca: dá para passar.
    walk(socket, { x: area.x - MUSIC_LEAVE_PX, y: lounge.y });
    skip(socket);
    await socket.waitFor(() => changes(socket).length === 1, "musicChanged");
  });

  it("em foco (#177) a música continua, e dá para passar", async () => {
    const { enter } = await office();
    const { socket } = await enter("ana");
    socket.send({ type: "setStatus", status: "busy", focus: { leftMs: null } });
    walk(socket, lounge);
    skip(socket);
    await socket.waitFor(() => changes(socket).length === 1, "musicChanged");
  });
});
