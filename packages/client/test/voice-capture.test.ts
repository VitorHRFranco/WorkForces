import { afterEach, describe, expect, it, vi } from "vitest";
import { openMic } from "../src/voice/capture";

describe("o microfone da conversa (#89)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("abre sem a redução de ruído do navegador, que abafa a voz sustentada", async () => {
    const getUserMedia = vi.fn(async (_options: { audio: MediaTrackConstraints }) => ({}) as MediaStream);
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    await openMic(null);
    await openMic("fone");
    for (const [{ audio }] of getUserMedia.mock.calls) expect(audio).toMatchObject({ echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 });
    expect(getUserMedia.mock.calls[1]![0].audio.deviceId).toEqual({ exact: "fone" });
  });
});
