import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SoundSender } from "../src/screen/sound";

class FakeAudio {
  constructor(readonly init: AudioDataInit) {}
  close() {}
}
beforeEach(() => void vi.stubGlobal("AudioData", FakeAudio));
afterEach(() => void vi.unstubAllGlobals());

function setup() {
  const waiting: ((data: AudioData | null) => void)[] = [];
  const log = { encoded: [] as AudioDataInit[], sent: [] as number[], stopped: 0, closed: 0 };
  let init: AudioEncoderInit;
  const encoder = { state: "configured", configure: () => {}, encode: (data: FakeAudio) => void log.encoded.push(data.init), close: () => {} };
  const sender = new SoundSender(
    { next: () => new Promise((resolve) => waiting.push(resolve)), stop: () => void log.stopped++ },
    { send: (seq) => void log.sent.push(seq), createEncoder: (given) => ((init = given), encoder as unknown as AudioEncoder) },
  );
  /** 10 ms com esta altura, de tantos canais. */
  const hear = async (level: number, channels = 2) => {
    const data = { numberOfFrames: 480, numberOfChannels: channels, sampleRate: 48_000, copyTo: (to: Float32Array, { planeIndex }: { planeIndex: number }) => to.fill(level * (planeIndex + 1)), close: () => void log.closed++ };
    waiting.shift()!(data as unknown as AudioData);
    await Promise.resolve().then(() => {});
    await Promise.resolve();
  };
  const packet = () => init.output({ byteLength: 1, copyTo: () => {} } as unknown as EncodedAudioChunk, {});
  return { sender, log, hear, packet, fail: () => init.error(new DOMException("x")), end: () => waiting.shift()!(null) };
}

describe("SoundSender (#118)", () => {
  it("só comprime com alguém vendo", async () => {
    const { sender, log, hear, packet } = setup();
    await hear(0.5);
    expect(log.encoded).toHaveLength(0);
    sender.setActive(true);
    await hear(0.5);
    packet();
    packet();
    sender.setActive(false);
    packet();
    expect(log.encoded).toHaveLength(1);
    expect(log.sent).toEqual([0, 1]);
    expect(log.closed).toBe(2);
  });

  it("com nada tocando não manda nada; o fim de um som ainda vai, e o tempo não pula", async () => {
    const { sender, log, hear } = setup();
    sender.setActive(true);
    for (let i = 0; i < 5; i++) await hear(0);
    expect(log.encoded).toHaveLength(0);
    await hear(0.5);
    for (let i = 0; i < 200; i++) await hear(0);
    expect(log.encoded).toHaveLength(51);
    await hear(0.5);
    expect(log.encoded.at(-1)!.timestamp).toBe(510_000);
  });

  it("um canal vai igual nos dois lados", async () => {
    const { sender, log, hear } = setup();
    sender.setActive(true);
    await hear(0.25, 1);
    await hear(0.25, 2);
    const sides = log.encoded.map(({ data }) => [(data as Float32Array)[0], (data as Float32Array)[480]]);
    expect(sides).toEqual([[0.25, 0.25], [0.25, 0.5]]);
  });

  it("o compressor que falha, ou a captura que acaba, só tira o som", async () => {
    const broken = setup();
    broken.sender.setActive(true);
    await broken.hear(0.5);
    broken.fail();
    expect(broken.log.stopped).toBe(1);
    const ended = setup();
    ended.end();
    await vi.waitFor(() => expect(ended.log.stopped).toBe(1));
  });
});
