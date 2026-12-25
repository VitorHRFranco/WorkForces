import { encodeScreen, type AppBridge, type ClientToServer, type ScreenPlace, type ScreenShare, type SideSocketEvent } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScreenController } from "../src/screen/controller";
import { placeKey, shareButtonState } from "../src/screen/share-button";

beforeEach(() => void vi.useFakeTimers({ now: 1_000 }));
afterEach(() => void vi.useRealTimers());
const settle = () => vi.advanceTimersByTimeAsync(0);
const ROOM: ScreenPlace = { kind: "room", id: "sala" };
const share = (id: number, viewers = 0, name = "bia"): ScreenShare => ({ id, place: ROOM, userId: 2, name, viewers });

function setup() {
  const log = { sent: [] as ClientToServer[], strip: [] as (number | null)[], opened: [] as number[], closed: [] as number[], packets: 0, ended: [] as string[], sender: [] as string[], source: 0, sounds: [] as string[], copy: [] as string[] };
  const world = { chooses: true, autoOpen: true, sends: true, capture: null as Promise<void> | null, captureFails: false };
  let onEvent: (id: number, event: SideSocketEvent) => void = () => {};
  let onStop: (byPerson: boolean) => void = () => {};
  let sendFrame: (key: boolean, timeMs: number, data: Uint8Array) => void = () => {};
  let endCapture: () => void = () => {};
  let first: () => void = () => {};
  let onMirror: (mirror: boolean) => void = () => {};
  const bridge: AppBridge["screen"] = {
    picker: async () => "list",
    sources: async () => [],
    hasSound: async () => true,
    choose: async (_id, sound) => (log.sounds.push(`escolha ${sound}`), world.chooses),
    sharing: (viewers) => void log.strip.push(viewers),
    onMirror: (listener) => {
      onMirror = listener;
      return () => {};
    },
    onStop: (listener) => {
      onStop = listener;
      return () => {};
    },
    open: (id) => {
      log.opened.push(id);
      if (world.autoOpen) queueMicrotask(() => onEvent(id, { type: "open" }));
    },
    send: () => void log.packets++,
    close: (id) => void log.closed.push(id),
    onEvent: (listener) => {
      onEvent = listener;
      return () => {};
    },
  };
  const controller = new ScreenController({
    bridge,
    canvas: {} as HTMLCanvasElement,
    copy: { element: {} as HTMLElement, show: (stream) => void log.copy.push(stream ? "mostra" : "para") },
    preview: () => "data:image/jpeg;base64,AAAA",
    sound: { play: (seq, opus) => void log.sounds.push(`toca ${seq} ${opus[0]}`), stop: () => void log.sounds.push("cala") },
    isMe: (userId) => userId === 1,
    send: (message) => world.sends && log.sent.push(message) > 0,
    onEnded: (reason, _place, by) => void log.ended.push(by ? `${reason} ${by}` : reason),
    now: () => Date.now(),
    capture: async () => {
      await world.capture;
      if (world.captureFails) throw new Error("não");
      return { stream: {} as MediaStream, next: () => new Promise(() => {}), stop: () => void log.source++ };
    },
    createSender: (source, deps) => {
      sendFrame = deps.send;
      endCapture = deps.onEnd;
      first = () => deps.onFirst({} as VideoFrame);
      return {
        setActive: (active) => void log.sender.push(active ? "anda" : "espera"),
        tune: (bitrate, key) => void log.sender.push(`${bitrate}${key ? " inteiro" : ""}`),
        behind: () => void log.sender.push("atrás"),
        stop: () => source.stop(),
      };
    },
  });
  const start = async () => {
    const result = controller.start(ROOM, "window:1:0");
    await settle();
    controller.apply({ type: "screenState", share: { ...share(7), userId: 1, name: "ana" } });
    controller.apply({ type: "screenAccepted", id: 7 });
    await settle();
    return result;
  };
  return { controller, log, world, start, event: (event: SideSocketEvent) => onEvent(log.opened.at(-1)!, event), stop: (byPerson: boolean) => onStop(byPerson), frame: () => sendFrame(true, 1, new Uint8Array([1])), endCapture: () => endCapture(), first: () => first(), mirror: (on: boolean) => onMirror(on) };
}

describe("compartilhar (#118)", () => {
  it("começa depois da conexão e do aceite, e a faixa conta quem vê", async () => {
    const { controller, log, start, frame } = setup();
    expect(await start()).toBeNull();
    expect(log.sent).toEqual([{ type: "screenStart", place: ROOM }]);
    expect(controller).toMatchObject({ sharing: true, others: null });
    expect(log.strip).toEqual([0]);
    controller.apply({ type: "screenState", share: { ...share(7, 2), userId: 1 } });
    expect(log.strip.at(-1)).toBe(2);
    expect(log.sender).toEqual(["espera", "anda"]);
    frame();
    expect(log.packets).toBe(1);
  });

  it("no meio do começo, a própria tela não aparece como a de outra pessoa", async () => {
    const { controller, log } = setup();
    void controller.start(ROOM, "window:1:0");
    await settle();
    controller.apply({ type: "screenState", share: { ...share(7), userId: 1 } });
    expect(controller.others).toBeNull();
    expect(log.sent.some((message) => message.type === "screenWatch")).toBe(false);
  });

  it("recusada, sem conexão ou sem captura: solta tudo e diz por quê", async () => {
    const refused = setup();
    const result = refused.controller.start(ROOM, "x");
    await settle();
    refused.controller.apply({ type: "screenRefused", reason: "busy" });
    expect(await result).toBe("busy");
    expect(refused.log).toMatchObject({ source: 1, strip: [null] });
    expect(refused.controller.live).toBe(false);

    // Outra pessoa já no ar: nem chega a capturar.
    const late = setup();
    late.controller.apply({ type: "screenState", share: share(3) });
    expect(await late.controller.start(ROOM, "x")).toBe("busy");
    expect(late.log).toMatchObject({ source: 0, strip: [], sounds: [], sent: [] });
    expect(late.controller.live).toBe(false);

    const offline = setup();
    offline.world.autoOpen = false;
    const waiting = offline.controller.start(ROOM, "x");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await waiting).toBe("connection");
    expect(offline.log.closed).toEqual(offline.log.opened);

    const gone = setup();
    gone.world.chooses = false;
    expect(await gone.controller.start(ROOM, "x")).toBe("capture");
    gone.world.chooses = true;
    gone.world.captureFails = true;
    expect(await gone.controller.start(ROOM, "x")).toBe("capture");
    // Na escolha do sistema, falhar é a pessoa ter desistido.
    expect(await gone.controller.start(ROOM, null)).toBe("cancelled");
  });

  it("cancelou com a escolha do sistema aberta: a captura que chega depois é solta, e a faixa fecha", async () => {
    const { controller, log, world } = setup();
    let pick = () => {};
    world.capture = new Promise((resolve) => (pick = resolve));
    const result = controller.start(ROOM, null);
    await settle();
    controller.stop();
    const before = log.strip.length;
    pick();
    expect(await result).toBe("cancelled");
    expect(log.source).toBe(1);
    // A captura chegou a ser liberada: a faixa dela fecha.
    expect(log.strip.length).toBeGreaterThan(before);
    expect(log.strip.at(-1)).toBeNull();
    expect(log.sent).toEqual([]);
  });

  it("cancelou enquanto o servidor aceitava: a tela não fica no ar", async () => {
    const { controller, log } = setup();
    const result = controller.start(ROOM, "x");
    await settle();
    controller.stop();
    expect(await result).toBe("cancelled");
    controller.apply({ type: "screenAccepted", id: 9 });
    expect(log.sent.at(-1)).toEqual({ type: "screenStop", id: 9 });
    expect(controller.live).toBe(false);
  });

  it("para pelo botão, pela faixa, pela janela fechada e pelo Ocupado sem aviso; o resto avisa", async () => {
    for (const how of ["botão", "faixa", "janela", "ocupado"]) {
      const { controller, log, start, stop, endCapture } = setup();
      await start();
      if (how === "botão") controller.stop();
      else if (how === "faixa") stop(true);
      else if (how === "janela") endCapture();
      else controller.setBusy(true);
      expect(log.sent.at(-1), how).toEqual({ type: "screenStop", id: 7 });
      expect(log.strip.at(-1), how).toBeNull();
      expect(log, how).toMatchObject({ source: 1, ended: [] });
      expect(controller.others, how).toBeNull();
      controller.apply({ type: "screenEnded", id: 7, reason: "stopped" });
      expect(log.ended, how).toEqual([]);
    }
    const left = setup();
    await left.start();
    left.controller.apply({ type: "screenEnded", id: 6, reason: "leftPlace" });
    expect(left.controller.sharing).toBe(true);
    left.controller.apply({ type: "screenEnded", id: 7, reason: "byHost", by: "caio" });
    expect(left.log).toMatchObject({ source: 1, ended: ["byHost caio"] });
    const dropped = setup();
    await dropped.start();
    dropped.controller.disconnected();
    dropped.controller.disconnected();
    expect(dropped.log.ended).toEqual(["connection"]);
    const cut = setup();
    await cut.start();
    cut.stop(false);
    expect(cut.log.ended).toEqual(["connection"]);
  });
});

describe("assistir (#118)", () => {
  const packet = (id: number) => ({ type: "packet", data: encodeScreen({ id, key: false, timeMs: 1, data: new Uint8Array([1]) }) }) as const;

  it("nada chega antes de a pessoa pedir para assistir; daí só valem os pacotes daquela tela", async () => {
    const { controller, log, event } = setup();
    controller.apply({ type: "screenState", share: share(3) });
    expect(controller.watching).toBe(false);
    expect(log).toMatchObject({ sent: [], opened: [] });
    controller.setWatching(true);
    expect(log.sent).toEqual([{ type: "screenWatch", id: 3, active: true }]);
    await settle();
    event(packet(2));
    event(packet(3));
    expect(controller.counts.received).toBe(1);
    controller.apply({ type: "screenState", share: null });
    expect(log.closed).toEqual(log.opened);
    expect(controller.others).toBeNull();
  });

  it("parar de assistir, minimizar e ficar Ocupado param de receber; a próxima tela espera o pedido", () => {
    const { controller, log } = setup();
    controller.apply({ type: "screenState", share: share(3) });
    controller.setWatching(true);
    controller.setWatching(false);
    expect(log.sent.at(-1)).toEqual({ type: "screenWatch", id: 3, active: false });
    expect(log.closed).toEqual(log.opened);
    controller.setWindowHidden(true);
    controller.setWatching(true);
    expect(log.sent).toHaveLength(2);
    controller.setWindowHidden(false);
    expect(log.sent.at(-1)).toEqual({ type: "screenWatch", id: 3, active: true });
    controller.setBusy(true);
    expect(log.sent.at(-1)).toEqual({ type: "screenWatch", id: 3, active: false });
    controller.setBusy(false);
    expect(log.sent.at(-1)).toEqual({ type: "screenWatch", id: 3, active: true });
    const before = log.sent.length;
    controller.apply({ type: "screenState", share: share(4) });
    expect(controller.watching).toBe(false);
    expect(log.sent.slice(before)).toEqual([]);
    // Quem sai do lugar e volta também recomeça sem ver.
    controller.setWatching(true);
    controller.apply({ type: "screenState", share: null });
    controller.apply({ type: "screenState", share: share(4) });
    expect(controller.watching).toBe(false);
  });

  it("o pedido que não coube no limite sai de novo", async () => {
    const { controller, log, world } = setup();
    world.sends = false;
    controller.apply({ type: "screenState", share: share(3) });
    controller.setWatching(true);
    world.sends = true;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log.sent).toEqual([{ type: "screenWatch", id: 3, active: true }]);
  });

  it("a tela nova não mostra a imagem da anterior; parar de assistir e voltar não apagam", () => {
    const { controller } = setup();
    controller.apply({ type: "screenState", share: share(3) });
    controller.setWatching(true);
    controller.canvas.width = 640;
    controller.apply({ type: "screenState", share: share(3, 1) });
    controller.setWatching(false);
    controller.setWatching(true);
    expect(controller.canvas.width).toBe(640);
    controller.apply({ type: "screenState", share: share(4) });
    controller.setWatching(true);
    expect(controller.canvas.width).toBe(0);
    // Outro escritório, ou o mesmo reiniciado: o número repetido é de outra tela.
    controller.canvas.width = 640;
    controller.disconnected();
    controller.apply({ type: "screenState", share: share(4) });
    controller.setWatching(true);
    expect(controller.canvas.width).toBe(0);
  });

  it("a escolha do sistema negada depois de cancelar não mexe na faixa de outro começo", async () => {
    const { controller, log, world } = setup();
    let deny = () => {};
    world.capture = new Promise((_, reject) => (deny = () => reject(new Error("negada"))));
    const result = controller.start(ROOM, null);
    await settle();
    controller.stop();
    const before = log.strip.length;
    deny();
    expect(await result).toBe("cancelled");
    expect(log.strip).toHaveLength(before);
  });

  it("a conexão da tela caiu: religa sozinha, cada vez com mais espera", async () => {
    const { controller, log, event, world } = setup();
    controller.apply({ type: "screenState", share: share(3) });
    controller.setWatching(true);
    await settle();
    world.autoOpen = false;
    event({ type: "close" });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log.opened).toHaveLength(2);
    event({ type: "close" });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(log.opened).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(log.opened).toHaveLength(3);
  });
});

describe("a sua própria cópia (#118)", () => {
  it("aparece sozinha, direto da captura, e some ao parar de compartilhar", async () => {
    const { controller, log, start } = setup();
    expect(controller.view).toBeNull();
    await start();
    expect(controller).toMatchObject({ view: "playing", tile: { own: true } });
    expect(log.copy).toEqual(["mostra"]);
    expect(log.sent.some((message) => message.type === "screenWatch")).toBe(false);
    controller.setWatching(false);
    expect(controller.view).toBe("invite");
    controller.setWatching(true);
    expect(controller.view).toBe("playing");
    controller.stop();
    expect(controller.view).toBeNull();
    expect(log.copy).toEqual(["mostra", "para", "mostra", "para"]);
  });

  it("para com o app fora de foco e volta com ele, menos se a pessoa a desligou", async () => {
    const { controller, log, start } = setup();
    await start();
    controller.setFocused(false);
    controller.setFocused(true);
    // Um piscar de foco (o da tela cheia, no Linux) não conta.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log.copy).toEqual(["mostra"]);
    controller.setFocused(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(controller.view).toBe("invite");
    expect(log.copy).toEqual(["mostra", "para"]);
    controller.setFocused(true);
    expect(controller.view).toBe("playing");
    controller.setWatching(false);
    controller.setFocused(false);
    await vi.advanceTimersByTimeAsync(300);
    controller.setFocused(true);
    expect(controller.view).toBe("invite");
  });

  it("fora de foco, a tela de outra pessoa continua", async () => {
    const { controller } = setup();
    controller.apply({ type: "screenState", share: share(3) });
    controller.setWatching(true);
    controller.setFocused(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(controller.view).toBe("playing");
  });

  it("espelho infinito: não começa sozinha, avisa antes, e só mostra se a pessoa aceitar", async () => {
    const { controller, log, start, mirror } = setup();
    mirror(true);
    await start();
    expect(controller.view).toBe("invite");
    expect(log.copy).toEqual([]);
    controller.setWatching(true);
    expect(controller.view).toBe("mirror");
    // Sair do app também deixa o aviso para trás.
    controller.setFocused(false);
    await vi.advanceTimersByTimeAsync(300);
    controller.setFocused(true);
    expect(controller.view).toBe("invite");
    controller.setWatching(true);
    controller.acceptMirror();
    expect(controller.view).toBe("playing");
    expect(log.copy).toEqual(["mostra"]);
    // Outra tela pergunta de novo.
    expect(await controller.change("screen:1:0", false)).toBeNull();
    expect(controller.view).toBe("invite");
    // A janela do app foi para o outro monitor.
    mirror(false);
    expect(controller.view).toBe("playing");
    mirror(true);
    expect(controller.view).toBe("invite");
  });

  it("trocando de tela, a cópia passa para a captura nova", async () => {
    const { controller, log, start } = setup();
    await start();
    expect(await controller.change("x", false)).toBeNull();
    expect(log.copy).toEqual(["mostra", "mostra"]);
  });
});

describe("a imagem desfocada (#118)", () => {
  it("sai do primeiro quadro, e de novo a cada troca de tela", async () => {
    const { controller, log, start, first } = setup();
    await start();
    log.sent.length = 0;
    first();
    const preview = { type: "screenPreview", id: 7, image: "data:image/jpeg;base64,AAAA" };
    expect(log.sent).toEqual([preview]);
    await controller.change("x", false);
    first();
    expect(log.sent).toEqual([preview, preview]);
    controller.stop();
    log.sent.length = 0;
    first();
    expect(log.sent).toEqual([]);
  });

  it("chega a quem está no lugar, com o nome de quem mostra", () => {
    const { controller } = setup();
    controller.apply({ type: "screenState", share: { ...share(3), preview: "data:image/jpeg;base64,BBBB" } });
    expect(controller).toMatchObject({ view: "invite", tile: { own: false, name: "bia", preview: "data:image/jpeg;base64,BBBB" } });
  });
});

describe("trocar de tela no ar (#118)", () => {
  it("a imagem nova segue no mesmo compartilhamento, com a qualidade de agora", async () => {
    const { controller, log, start } = setup();
    await start();
    controller.apply({ type: "screenState", share: { ...share(7, 2), userId: 1 } });
    controller.apply({ type: "screenTune", id: 7, bitrate: 900_000, keyFrame: false });
    log.sender.length = log.strip.length = log.sent.length = 0;
    expect(controller.showing).toMatchObject({ sourceId: "window:1:0", sound: false });
    expect(await controller.change("screen:0:0", true)).toBeNull();
    expect(log.source).toBe(1);
    expect(log.sender).toEqual(["900000", "anda"]);
    expect(log.strip).toEqual([2]);
    expect(log.sent).toEqual([]);
    expect(controller.showing).toMatchObject({ sourceId: "screen:0:0", sound: true });
  });

  it("se a captura falha, o de antes continua no ar", async () => {
    const { controller, log, world, start } = setup();
    await start();
    log.strip.length = 0;
    world.captureFails = true;
    expect(await controller.change("x", false)).toBe("capture");
    expect(await controller.change(null, false)).toBe("cancelled");
    world.chooses = false;
    expect(await controller.change("x", false)).toBe("capture");
    expect(controller).toMatchObject({ sharing: true, showing: { sourceId: "window:1:0" } });
    expect(log).toMatchObject({ source: 0, strip: [] });
  });

  it("desistir da troca solta só a captura nova; parar no meio solta as duas", async () => {
    const wait = async (act: (controller: ScreenController) => void) => {
      const { controller, log, world, start } = setup();
      await start();
      let pick = () => {};
      world.capture = new Promise((resolve) => (pick = resolve));
      const result = controller.change(null, false);
      await settle();
      act(controller);
      pick();
      expect(await result).toBe("cancelled");
      return { controller, log };
    };
    const gaveUp = await wait((controller) => controller.cancel());
    expect(gaveUp.log.source).toBe(1);
    expect(gaveUp.controller.sharing).toBe(true);
    const stopped = await wait((controller) => controller.stop());
    expect(stopped.log.source).toBe(2);
    expect(stopped.controller.live).toBe(false);
    expect(stopped.log.strip.at(-1)).toBeNull();
  });
});

describe("o som do computador (#118)", () => {
  it("só vai se a pessoa marcou", async () => {
    const { controller, log } = setup();
    void controller.start(ROOM, "window:1:0", true);
    await settle();
    controller.stop();
    void controller.start(ROOM, "window:1:0");
    await settle();
    expect(log.sounds.filter((one) => one.startsWith("escolha"))).toEqual(["escolha true", "escolha false"]);
  });

  it("toca só o da tela a que você assiste, e cala quando ela some ou você para de assistir", async () => {
    const { controller, log, event } = setup();
    const sound = (id: number, seq: number) => event({ type: "packet", data: encodeScreen({ id, key: false, sound: true, timeMs: seq, data: new Uint8Array([5]) }) });
    controller.apply({ type: "screenState", share: share(3) });
    controller.setWatching(true);
    await settle();
    log.sounds.length = 0;
    sound(3, 0x1_0002);
    sound(4, 9);
    expect(log.sounds).toEqual(["toca 2 5"]);
    expect(controller.counts).toMatchObject({ heard: 1, received: 0 });
    controller.setWatching(false);
    expect(log.sounds.at(-1)).toBe("cala");
    sound(3, 0x1_0003);
    expect(log.sounds.at(-1)).toBe("cala");
  });
});

describe("o botão (#118)", () => {
  it("os quatro estados", () => {
    expect(shareButtonState({ live: false, canShare: true, others: null })).toEqual({ kind: "ready" });
    expect(shareButtonState({ live: true, canShare: true, others: null })).toEqual({ kind: "live" });
    expect(shareButtonState({ live: false, canShare: true, others: share(1) })).toEqual({ kind: "taken", name: "bia" });
    // Na mesa de outra pessoa, mesmo com ela no ar.
    expect(shareButtonState({ live: false, canShare: false, others: share(1) })).toEqual({ kind: "barred" });
  });

  it("a chave do lugar separa sala, mesa e corredor", () => {
    expect(new Set([placeKey(null), placeKey(ROOM), placeKey({ kind: "desk", id: "sala" })]).size).toBe(3);
  });
});
