import { SCREEN } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScreenReceiver } from "../src/screen/receiver";
import { fitScreen, ScreenSender } from "../src/screen/sender";

interface Fake {
  displayWidth: number;
  displayHeight: number;
  closed: boolean;
}
const made: Fake[] = [];
class FakeFrame {
  closed = false;
  displayWidth: number;
  displayHeight: number;
  timestamp: number;
  constructor(from: Fake, init: { timestamp: number }) {
    this.displayWidth = from.displayWidth;
    this.displayHeight = from.displayHeight;
    this.timestamp = init.timestamp;
    made.push(this);
  }
  close() {
    this.closed = true;
  }
}
class FakeChunk {
  type: string;
  constructor(init: { type: string }) {
    this.type = init.type;
  }
}
const frame = (width = 1280, height = 720): VideoFrame => {
  const fake = Object.assign(Object.create(FakeFrame.prototype), { displayWidth: width, displayHeight: height, closed: false }) as Fake;
  made.push(fake);
  return fake as unknown as VideoFrame;
};

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000 });
  vi.stubGlobal("VideoFrame", FakeFrame);
  vi.stubGlobal("EncodedVideoChunk", FakeChunk);
  made.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = () => vi.advanceTimersByTimeAsync(0);

function sender() {
  const waiting: ((frame: VideoFrame | null) => void)[] = [];
  const log = { keys: [] as boolean[], configs: [] as { width: number; height: number; bitrate: number }[], sent: [] as boolean[], ended: 0, stopped: 0 };
  const encoder = {
    state: "configured",
    encodeQueueSize: 0,
    init: null as VideoEncoderInit | null,
    configure: (config: VideoEncoderConfig) => void log.configs.push({ width: config.width, height: config.height, bitrate: config.bitrate! }),
    encode: (_: VideoFrame, options: { keyFrame: boolean }) => {
      log.keys.push(options.keyFrame);
      encoder.init!.output({ type: options.keyFrame ? "key" : "delta", timestamp: 1, byteLength: 1, copyTo: () => {} } as unknown as EncodedVideoChunk);
    },
    close: () => void (encoder.state = "closed"),
  };
  const it = new ScreenSender(
    { next: () => new Promise((resolve) => void waiting.push(resolve)), stop: () => void log.stopped++ },
    {
      send: (key) => void log.sent.push(key),
      onEnd: () => void log.ended++,
      now: () => Date.now(),
      createEncoder: (init) => {
        encoder.init = init;
        return encoder as unknown as VideoEncoder;
      },
    },
  );
  const capture = async (next: VideoFrame | null) => {
    waiting.shift()!(next);
    await settle();
  };
  return { it, log, encoder, capture };
}

describe("quem compartilha (#118)", () => {
  it("cabe em 1920×1080 sem esticar, sempre com medidas pares", () => {
    expect(fitScreen(3840, 2160)).toEqual({ width: 1920, height: 1080 });
    expect(fitScreen(801, 601)).toEqual({ width: 802, height: 602 });
    expect(fitScreen(1000, 3000)).toEqual({ width: 360, height: 1080 });
    expect(fitScreen(1, 1)).toEqual({ width: 2, height: 2 });
  });

  it("sem ninguém vendo não comprime; quem chega com a tela parada recebe o último quadro, inteiro", async () => {
    const { it: screen, log, capture } = sender();
    await capture(frame());
    expect(log.keys).toEqual([]);
    screen.setActive(true);
    expect(log.keys).toEqual([true]);
    screen.tune(1_000_000, true);
    expect(log.keys).toEqual([true, true]);
    expect(log.configs.at(-1)!.bitrate).toBe(1_000_000);
  });

  it("depois de parar, repete o quadro umas vezes para a imagem assentar, e para", async () => {
    const { it: screen, log, capture } = sender();
    screen.setActive(true);
    await capture(frame());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(log.keys).toEqual([true, false, false, false, false]);
  });

  it("a janela mudou de tamanho: refaz o compressor e manda um quadro inteiro", async () => {
    const { it: screen, log, capture } = sender();
    screen.setActive(true);
    await capture(frame());
    await capture(frame());
    await capture(frame(1000, 700));
    expect(log.keys).toEqual([true, false, true]);
    expect(log.configs.map(({ width }) => width)).toEqual([1280, 1000]);
  });

  it("computador lento: pula o quadro, e o pedido de um inteiro não se perde", async () => {
    const { it: screen, log, encoder, capture } = sender();
    screen.setActive(true);
    await capture(frame());
    encoder.encodeQueueSize = 3;
    await capture(frame());
    screen.tune(SCREEN.maxBitrate, true);
    expect(log.keys).toEqual([true]);
    encoder.encodeQueueSize = 0;
    await vi.advanceTimersByTimeAsync(300);
    expect(log.keys).toEqual([true, true]);
  });

  it("o envio ficou para trás: corta a qualidade até um quarto, e volta aos poucos", async () => {
    const { it: screen, log, capture } = sender();
    screen.setActive(true);
    await capture(frame());
    for (let i = 0; i < 4; i++) screen.behind();
    expect(log.configs.at(-1)!.bitrate).toBe(SCREEN.maxBitrate / 4);
    expect(log.keys.at(-1)).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    await capture(frame());
    expect(log.configs.at(-1)!.bitrate).toBe(SCREEN.maxBitrate / 2);
  });

  it("a janela fechou: solta tudo e avisa uma vez; parar de propósito não avisa", async () => {
    const closed = sender();
    closed.it.setActive(true);
    await closed.capture(frame());
    await closed.capture(null);
    expect(closed.log).toMatchObject({ ended: 1, stopped: 1 });
    expect(closed.encoder.state).toBe("closed");
    expect(made.every((one) => one.closed)).toBe(true);

    const stopped = sender();
    stopped.it.stop();
    await stopped.capture(frame());
    expect(stopped.log).toMatchObject({ ended: 0, stopped: 1 });
    expect(made.every((one) => one.closed)).toBe(true);
  });
});

describe("quem assiste (#118)", () => {
  function receiver() {
    const log = { decoded: [] as string[], drawn: 0, broken: 0, created: 0 };
    const decoder = { state: "configured", decodeQueueSize: 0, fail: false, configure: () => {}, close: () => {}, decode: (chunk: FakeChunk) => {
      if (decoder.fail) throw new Error("ruim");
      log.decoded.push(chunk.type);
    } };
    const inits: VideoDecoderInit[] = [];
    const it = new ScreenReceiver({
      draw: () => void log.drawn++,
      onBroken: () => void log.broken++,
      createDecoder: (init) => {
        log.created++;
        inits.push(init);
        // Cada um é outro objeto, como no navegador.
        return Object.create(decoder) as VideoDecoder;
      },
    });
    return { it, log, decoder, inits };
  }
  const data = new Uint8Array([1]);

  it("ignora tudo até o primeiro quadro inteiro", () => {
    const { it: screen, log } = receiver();
    screen.push(false, 1, data);
    screen.push(true, 2, data);
    screen.push(false, 3, data);
    expect(log.decoded).toEqual(["key", "delta"]);
  });

  it("a imagem não abriu: pede de novo, uma vez, e recomeça do próximo inteiro", () => {
    const { it: screen, log, decoder, inits } = receiver();
    screen.push(true, 1, data);
    decoder.fail = true;
    screen.push(false, 2, data);
    expect(log.broken).toBe(1);
    // O erro atrasado do decodificador antigo não derruba o novo.
    decoder.fail = false;
    screen.push(false, 3, data);
    screen.push(true, 4, data);
    inits[0]!.error(new DOMException("velho"));
    expect(log).toMatchObject({ broken: 1, created: 2, decoded: ["key", "key"] });
    inits[1]!.error(new DOMException("novo"));
    expect(log.broken).toBe(2);
  });

  it("ficou para trás: recomeça em vez de atrasar", () => {
    const { it: screen, log, decoder } = receiver();
    screen.push(true, 1, data);
    decoder.decodeQueueSize = 31;
    screen.push(false, 2, data);
    expect(log.broken).toBe(1);
  });
});
