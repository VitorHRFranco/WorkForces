import { describe, expect, it } from "vitest";
import { DEFAULT_VOICE_PREFS, VOICE, encodeVoiceDown, encodeVoiceUp, isPttKey, parseVoiceDown, parseVoicePrefs, parseVoiceUp, voiceGain } from "../src/index.js";

describe("pacotes de voz (#89)", () => {
  const opus = new Uint8Array([7, 8, 9]);

  it("vão e voltam, também de dentro de um buffer maior", () => {
    const up = encodeVoiceUp(65_537, opus);
    expect(parseVoiceUp(up)).toEqual({ seq: 1, opus });
    const down = encodeVoiceDown(4_000_000_000, up);
    const padded = new Uint8Array(down.length + 5);
    padded.set(down, 5);
    expect(parseVoiceDown(padded.subarray(5))).toEqual({ playerId: 4_000_000_000, seq: 1, opus });
  });

  it("vazio, cortado ou grande demais não vale", () => {
    expect(parseVoiceUp(new Uint8Array(0))).toBeNull();
    expect(parseVoiceUp(new Uint8Array(2))).toBeNull();
    expect(parseVoiceUp(new Uint8Array(2 + VOICE.maxPacketBytes))).not.toBeNull();
    expect(parseVoiceUp(new Uint8Array(3 + VOICE.maxPacketBytes))).toBeNull();
    expect(parseVoiceDown(new Uint8Array(3))).toBeNull();
    expect(parseVoiceDown(encodeVoiceDown(0, encodeVoiceUp(1, opus)))).toBeNull();
  });
});

describe("voiceGain (#89)", () => {
  it("inteira de perto, metade no meio do caminho, nada longe", () => {
    expect([0, 96, 160, 224, 900].map(voiceGain)).toEqual([1, 1, 0.5, 0, 0]);
  });
});

describe("preferências de voz (#89)", () => {
  it("sem nada, ou com lixo, são o padrão: apertar V para falar, ouvindo", () => {
    for (const value of [undefined, null, "x", [1], { mode: 3, pttKey: "KeyW", micId: "", outputId: 4, volume: 2, hearing: "não", noiseReduction: 0 }]) {
      expect(parseVoicePrefs(value)).toEqual(DEFAULT_VOICE_PREFS);
    }
    expect(DEFAULT_VOICE_PREFS).toMatchObject({ mode: "ptt", pttKey: "KeyV", hearing: true, noiseReduction: true });
  });

  it("as escolhidas ficam", () => {
    const prefs = { mode: "open", pttKey: "F8", micId: "m", outputId: "o", volume: 0.3, hearing: false, noiseReduction: false } as const;
    expect(parseVoicePrefs(prefs)).toEqual(prefs);
  });

  it("as teclas que o app já usa não servem para falar", () => {
    for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "Digit1", "Digit5", "Numpad3", "Enter", "Escape", "Tab", "ControlLeft", "MetaLeft"]) expect(isPttKey(code), code).toBe(false);
    for (const code of ["KeyV", "KeyT", "Space", "F9", "Digit0"]) expect(isPttKey(code), code).toBe(true);
  });
});
