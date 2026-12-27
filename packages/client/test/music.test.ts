import { LOUNGE_TRACKS, type SoundPrefs } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMusic, type Music, type MusicWorld } from "../src/audio/music";

const OFF = { on: false, volume: 0.4 };
let saved: SoundPrefs[];
let fail: boolean;
let answer: (prefs: SoundPrefs) => void;
let world: MusicWorld;
let music: Music;
let played: string[];
let outputs: (string | null)[];

const player = () => ({
  onEnded: null,
  play: async (id: string) => (played.push(id), true),
  ramp: () => {},
  stop: () => {},
  position: () => 0,
  setOutput: (id: string | null) => void outputs.push(id),
  devicesChanged: () => {},
  close: () => void played.push("close"),
  state: () => ({ track: null, at: 0, gain: 0 }),
});

beforeEach(() => {
  vi.useFakeTimers();
  saved = [];
  played = [];
  outputs = [];
  fail = false;
  world = { inside: true, speaking: false, quiet: false, outputId: null };
  const prefs = {
    get: () => new Promise<SoundPrefs>((resolve) => (answer = resolve)),
    set: async (next: SoundPrefs) => {
      if (fail) throw new Error("disco cheio");
      saved.push(next);
    },
  };
  music = createMusic(prefs, () => world, player());
  music.sync({ track: LOUNGE_TRACKS[0]!.id, at: 0 });
});
afterEach(() => {
  music.dispose();
  vi.useRealTimers();
});

describe("a preferência da música (#125)", () => {
  it("nada toca antes de ler a escolha da pessoa", async () => {
    await vi.advanceTimersByTimeAsync(500);
    expect(played).toEqual([]);
    expect(music.loaded).toBe(false);
    answer({ on: true, volume: 0.2 });
    await vi.advanceTimersByTimeAsync(200);
    expect(music.loaded).toBe(true);
    expect(music.prefs).toEqual({ on: true, volume: 0.2 });
    expect(played).toEqual([LOUNGE_TRACKS[0]!.id]);
  });

  it("quem desligou não ouve nada, e ligar vale na hora e fica gravado", async () => {
    answer(OFF);
    await vi.advanceTimersByTimeAsync(500);
    expect(played).toEqual([]);
    const seen = vi.fn();
    music.subscribe(seen);
    music.save({ on: true, volume: 0.4 });
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toHaveBeenCalled();
    expect(played).toHaveLength(1);
    expect(saved).toEqual([{ on: true, volume: 0.4 }]);
  });

  it("arrastar o volume só grava ao soltar; se não gravar, volta ao que estava gravado", async () => {
    answer({ on: true, volume: 0.4 });
    await vi.advanceTimersByTimeAsync(0);
    music.preview({ on: true, volume: 0.6 });
    music.preview({ on: true, volume: 0.8 });
    expect(saved).toEqual([]);
    expect(music.prefs.volume).toBe(0.8);
    fail = true;
    music.save(music.prefs);
    await vi.advanceTimersByTimeAsync(0);
    expect(music.prefs).toEqual({ on: true, volume: 0.4 });
  });

  it("a falha de uma gravação antiga não desfaz a mais nova", async () => {
    answer({ on: true, volume: 0.4 });
    await vi.advanceTimersByTimeAsync(0);
    fail = true;
    music.save({ on: true, volume: 0.6 });
    fail = false;
    music.save({ on: true, volume: 0.9 });
    await vi.advanceTimersByTimeAsync(0);
    expect(music.prefs.volume).toBe(0.9);
  });

  it("toca na saída de som das vozes, e segue a troca dela", async () => {
    answer(OFF);
    world.outputId = "fone";
    await vi.advanceTimersByTimeAsync(300);
    world.outputId = null;
    await vi.advanceTimersByTimeAsync(300);
    expect(outputs).toEqual(["fone", null]);
  });

  it("sair do escritório fecha o som", () => {
    music.dispose();
    expect(played).toEqual(["close"]);
  });
});
