import { encodeScreen, parseScreen, SCREEN, type ScreenPlace, type ServerToClient } from "@workforces/protocol";
import type { WebSocket } from "ws";
import { describe, expect, it } from "vitest";
import { ScreenRelay } from "../src/realtime/screen.js";
import type { World } from "../src/realtime/world.js";

const SALA: ScreenPlace = { kind: "room", id: "reuniao" };
const MESA: ScreenPlace = { kind: "desk", id: "mesa-1" };

class FakeSocket {
  readyState = 1;
  bufferedAmount = 0;
  readonly sent: { mark: number; key: boolean }[] = [];
  private readonly on_ = new Map<string, (...args: never[]) => void>();
  on(event: string, listener: (...args: never[]) => void) {
    this.on_.set(event, listener);
  }
  receive(bytes: Uint8Array) {
    (this.on_.get("message") as unknown as (data: Buffer, binary: boolean) => void)(Buffer.from(bytes), true);
  }
  send(bytes: Uint8Array) {
    const packet = parseScreen(bytes)!;
    this.sent.push({ mark: packet.data[0]!, key: packet.key });
  }
  terminate() {
    this.readyState = 3;
    (this.on_.get("close") as unknown as (() => void) | undefined)?.();
  }
  close() {
    this.terminate();
  }
}

/** ana (1) é a dona da mesa-1; todos começam na sala. */
function setup(ids = [1, 2, 3]) {
  const clock = { now: 1_000_000 };
  const places = new Map<number, ScreenPlace | null>(ids.map((id) => [id, SALA]));
  const world = {
    online: () => [...places.keys()].map((id) => ({ id, name: `p${id}` })),
    screenPlaceOf: (id: number) => places.get(id) ?? null,
    canShareScreen: (id: number, place: ScreenPlace) => place.kind === "room" || id === 1,
  } as unknown as World;
  const told: { to: number; message: ServerToClient }[] = [];
  const relay = new ScreenRelay(world, () => clock.now, (to, message) => told.push({ to, message }), () => {});
  const sockets = new Map<number, FakeSocket>();
  const link = (id: number) => {
    const socket = new FakeSocket();
    sockets.set(id, socket);
    relay.attach(id, socket as unknown as WebSocket);
    return socket;
  };
  ids.forEach(link);
  const of = <T extends ServerToClient["type"]>(to: number, type: T) => told.filter((t) => t.to === to && t.message.type === type).map((t) => t.message as Extract<ServerToClient, { type: T }>);
  const frame = (id: number, mark: number, key = false, size = 3, from = 1) => sockets.get(from)!.receive(encodeScreen({ id, key, timeMs: 0, data: new Uint8Array(size).fill(mark) }));
  const seen = (id: number) => sockets.get(id)!.sent.map((packet) => packet.mark);
  const keysAsked = () => of(1, "screenTune").filter((message) => message.keyFrame).length;
  const share = (place = SALA) => {
    const id = relay.start(1, place);
    if (typeof id !== "number") throw new Error(id);
    return id;
  };
  return { clock, places, relay, sockets, link, of, frame, seen, keysAsked, share };
}

describe("ScreenRelay (#118)", () => {
  it("quem assiste começa num quadro inteiro; quem não pediu para ver não recebe", () => {
    const { relay, frame, seen, share, keysAsked } = setup();
    const id = share();
    relay.watch(2, id, true);
    expect(keysAsked()).toBe(1);
    frame(id, 1);
    frame(id, 2, true);
    frame(id, 3);
    expect(seen(2)).toEqual([2, 3]);
    expect(seen(3)).toEqual([]);
    expect(seen(1)).toEqual([]);
    relay.watch(2, id, false);
    frame(id, 4);
    expect(seen(2)).toEqual([2, 3]);
  });

  it("confere o lugar a cada quadro, mesmo antes de alguém avisar que a pessoa saiu", () => {
    const { relay, places, frame, seen, share, of } = setup();
    const id = share();
    relay.watch(2, id, true);
    frame(id, 1, true);
    places.set(2, null);
    frame(id, 2);
    expect(seen(2)).toEqual([1]);
    relay.recheck(2);
    expect(of(2, "screenState").at(-1)).toEqual({ type: "screenState", share: null });
    expect(relay.shareIn(SALA)?.viewers).toBe(0);
    relay.watch(2, id, true);
    expect(relay.shareIn(SALA)?.viewers).toBe(0);
  });

  it("só quem compartilha manda, e só na tela dele", () => {
    const { relay, frame, seen, share } = setup();
    const id = share();
    relay.watch(2, id, true);
    frame(id, 9, true, 3, 3);
    frame(id + 1, 9, true);
    expect(seen(2)).toEqual([]);
    relay.stop(id, "stopped");
    frame(id, 9, true);
    expect(seen(2)).toEqual([]);
  });

  it("a miniatura é só de quem compartilha, e vai a quem está no lugar e a quem chega depois", () => {
    const { relay, places, share, of } = setup();
    places.set(3, null);
    const id = share();
    const image = "data:image/jpeg;base64,AAAA";
    relay.preview(2, id, "data:image/jpeg;base64,BBBB");
    relay.preview(1, id + 1, image);
    expect(of(2, "screenState").at(-1)?.share).not.toHaveProperty("preview");
    relay.preview(1, id, image);
    expect(of(2, "screenState").at(-1)?.share).toMatchObject({ preview: image, viewers: 0 });
    expect(of(3, "screenState")).toEqual([]);
    places.set(3, SALA);
    relay.recheck(3);
    expect(of(3, "screenState").at(-1)?.share).toMatchObject({ preview: image });
  });

  it("uma tela por lugar, com a conexão pronta, e só onde a pessoa está e pode", () => {
    const { relay, places, share, sockets } = setup();
    expect(relay.start(1, MESA)).toBe("notHere");
    places.set(2, MESA);
    expect(relay.start(2, MESA)).toBe("notHere");
    share();
    expect(relay.start(3, SALA)).toBe("busy");
    places.set(1, MESA);
    relay.recheck(1);
    sockets.get(3)!.terminate();
    expect(relay.start(3, SALA)).toBe("connection");
    expect(typeof relay.start(1, MESA)).toBe("number");
    expect(relay.shareIn(MESA)).toMatchObject({ userId: 1, name: "p1" });
  });

  it("acaba quando quem compartilha sai do lugar, perde a conexão ou para, e todos ficam sabendo", () => {
    const { relay, places, share, of, sockets, link } = setup();
    share();
    places.set(1, null);
    relay.recheck(1);
    expect(of(1, "screenEnded").at(-1)?.reason).toBe("leftPlace");
    expect(of(2, "screenState").at(-1)?.share).toBeNull();
    places.set(1, SALA);
    share();
    sockets.get(1)!.terminate();
    expect(of(1, "screenEnded").at(-1)?.reason).toBe("connection");
    link(1);
    relay.stop(share(), "byHost", "bia");
    expect(of(1, "screenEnded").at(-1)).toMatchObject({ reason: "byHost", by: "bia" });
    expect(relay.shareIn(SALA)).toBeNull();
  });

  it("a mesa que perde o dono encerra a tela dela sem ninguém andar", () => {
    const { relay, places, share, of } = setup();
    places.set(1, MESA);
    places.set(2, MESA);
    share(MESA);
    places.set(1, null);
    places.set(2, null);
    relay.recheck();
    expect(relay.shareIn(MESA)).toBeNull();
    expect(of(1, "screenEnded").at(-1)?.reason).toBe("leftPlace");
    expect(of(2, "screenState").at(-1)?.share).toBeNull();
  });

  it("quem fica para trás espera um quadro inteiro, sem atrasar os outros nem pedir demais", () => {
    const { relay, clock, frame, seen, share, sockets, keysAsked } = setup();
    const id = share();
    relay.watch(2, id, true);
    relay.watch(3, id, true);
    frame(id, 1, true);
    sockets.get(2)!.bufferedAmount = 10 * 1024 * 1024;
    frame(id, 2);
    frame(id, 3);
    sockets.get(2)!.bufferedAmount = 0;
    frame(id, 4);
    expect(seen(2)).toEqual([1]);
    expect(seen(3)).toEqual([1, 2, 3, 4]);
    const before = keysAsked();
    clock.now += 2_000;
    relay.tick();
    expect(keysAsked()).toBe(before);
    clock.now += 3_000;
    relay.tick();
    expect(keysAsked()).toBe(before + 1);
    frame(id, 5, true);
    frame(id, 6);
    expect(seen(2)).toEqual([1, 5, 6]);
  });

  it("um quadro inteiro que não chega é pedido de novo, mas não a cada segundo", () => {
    const { relay, clock, share, keysAsked } = setup();
    const id = share();
    relay.watch(2, id, true);
    for (let i = 0; i < 4; i++) {
      clock.now += 1_000;
      relay.tick();
    }
    expect(keysAsked()).toBe(1);
    clock.now += 1_000;
    relay.tick();
    expect(keysAsked()).toBe(2);
    clock.now += 1_000;
    relay.watch(3, id, true);
    expect(keysAsked()).toBe(3);
  });

  it("acima da cota, o pedaço se perde e todos esperam um quadro inteiro", () => {
    const { relay, clock, frame, seen, share } = setup();
    const id = share();
    relay.watch(2, id, true);
    frame(id, 1, true, 900 * 1024);
    frame(id, 2, false, 300 * 1024);
    frame(id, 3);
    expect(seen(2)).toEqual([1]);
    clock.now += 2_000;
    frame(id, 4);
    frame(id, 5, true);
    expect(seen(2)).toEqual([1, 5]);
  });

  it("divide a internet entre todos os que assistem, em qualquer lugar do escritório", () => {
    const ids = Array.from({ length: 14 }, (_, i) => i + 1);
    const { relay, places, of } = setup(ids);
    places.set(1, MESA);
    places.set(14, MESA);
    const desk = relay.start(1, MESA) as number;
    const room = relay.start(2, SALA) as number;
    expect(of(1, "screenTune").at(-1)?.bitrate).toBe(SCREEN.maxBitrate);
    for (let id = 3; id <= 13; id++) relay.watch(id, room, true);
    relay.watch(14, desk, true);
    expect(of(1, "screenTune").at(-1)?.bitrate).toBe(1_000_000);
    expect(of(2, "screenTune").at(-1)?.bitrate).toBe(1_000_000);
    relay.stop(room, "stopped");
    expect(of(1, "screenTune").at(-1)?.bitrate).toBe(SCREEN.maxBitrate);
  });

  it("com a maioria atrasada a qualidade cai até um quarto, e volta depois", () => {
    const { relay, clock, frame, share, sockets, of } = setup();
    const id = share();
    relay.watch(2, id, true);
    frame(id, 1, true);
    const bitrate = () => of(1, "screenTune").at(-1)!.bitrate;
    sockets.get(2)!.bufferedAmount = 10 * 1024 * 1024;
    for (let i = 0; i < 8; i++) {
      frame(id, 2);
      relay.tick();
      clock.now += 1_000;
    }
    expect(bitrate()).toBe(500_000);
    sockets.get(2)!.bufferedAmount = 0;
    for (let i = 0; i < 30; i++) {
      frame(id, 3, true);
      relay.tick();
      clock.now += 1_000;
    }
    expect(bitrate()).toBe(SCREEN.maxBitrate);
  });

  it("de uma mesa com tela para a vizinha: o último aviso é o da tela nova", () => {
    const { relay, places, of } = setup();
    places.set(1, MESA);
    expect(relay.start(1, MESA)).toBeTypeOf("number");
    expect(relay.start(3, SALA)).toBeTypeOf("number");
    // bia (2) estava na sala, e a da mesa nasceu antes.
    places.set(2, MESA);
    relay.recheck(2);
    expect(of(2, "screenState").at(-1)!.share?.place).toEqual(MESA);
    places.set(2, SALA);
    relay.recheck(2);
    expect(of(2, "screenState").at(-1)!.share?.place).toEqual(SALA);
  });

  it("uma enxurrada de pacotes miúdos não passa, e a imagem volta num quadro inteiro", () => {
    const { relay, frame, seen, share, clock } = setup();
    const id = share();
    relay.watch(2, id, true);
    for (let i = 0; i < 1_000; i++) frame(id, 1, true);
    expect(seen(2).length).toBeLessThanOrEqual(60);
    const before = seen(2).length;
    clock.now += 1_000;
    frame(id, 2);
    expect(seen(2)).toHaveLength(before);
    frame(id, 3, true);
    expect(seen(2).at(-1)).toBe(3);
  });

  it("uma pessoa que recomeça sem parar não força quadros inteiros para todos", () => {
    const { relay, share, clock, keysAsked } = setup();
    const id = share();
    for (let second = 0; second < 30; second++) {
      relay.watch(2, id, false);
      relay.watch(2, id, true);
      clock.now += 1_000;
      relay.tick();
    }
    expect(keysAsked()).toBeLessThanOrEqual(15);
  });

  it("só conta quem recebe: a conexão da tela que cai sai da conta, e volta com ela", () => {
    const { relay, share, sockets, link, of } = setup();
    const id = share();
    relay.watch(2, id, true);
    expect(of(1, "screenState").at(-1)!.share!.viewers).toBe(1);
    sockets.get(2)!.terminate();
    expect(of(1, "screenState").at(-1)!.share!.viewers).toBe(0);
    link(2);
    expect(of(1, "screenState").at(-1)!.share!.viewers).toBe(1);
  });

  it("esconder e mostrar três vezes seguidas, com a conexão abrindo depois do pedido, ainda pede a imagem logo", () => {
    const { relay, share, sockets, link, keysAsked, clock } = setup();
    const id = share();
    for (let time = 1; time <= 3; time++) {
      sockets.get(2)!.terminate();
      relay.watch(2, id, true);
      link(2);
      clock.now += 1_000;
      relay.tick();
      expect(keysAsked(), `vez ${time}`).toBeGreaterThanOrEqual(time);
      relay.watch(2, id, false);
    }
  });

  it("o som vai só a quem assiste, dali mesmo, e só de quem compartilha", () => {
    const { relay, share, sockets, seen, places } = setup([1, 2, 3, 4]);
    const id = share();
    const sound = (mark: number, from = 1) => sockets.get(from)!.receive(encodeScreen({ id, key: false, sound: true, timeMs: 0, data: new Uint8Array([mark]) }));
    relay.watch(2, id, true);
    relay.watch(4, id, true);
    // Antes do primeiro quadro inteiro o som já toca.
    sound(1);
    sound(9, 3);
    expect([seen(2), seen(3), seen(4)]).toEqual([[1], [], [1]]);
    places.set(4, null);
    sockets.get(2)!.bufferedAmount = 600 * 1024;
    sound(2);
    sockets.get(2)!.bufferedAmount = 0;
    sound(3);
    expect([seen(2), seen(4)]).toEqual([[1, 3], [1]]);
  });

  it("o som tem o próprio limite, e passar dele não derruba a imagem", () => {
    const { relay, share, sockets, seen, frame } = setup();
    const id = share();
    relay.watch(2, id, true);
    frame(id, 1, true);
    for (let i = 0; i < 150; i++) sockets.get(1)!.receive(encodeScreen({ id, key: false, sound: true, timeMs: i, data: new Uint8Array([7]) }));
    frame(id, 2);
    expect(seen(2).filter((mark) => mark === 7)).toHaveLength(100);
    expect(seen(2).at(-1)).toBe(2);
  });
});
