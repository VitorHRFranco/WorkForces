import { LOUNGE_TRACKS } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoungeMusic, type MusicPlayer } from "../src/audio/lounge-music";

const [first, second, third] = LOUNGE_TRACKS;
const VOLUME = 0.4;

/** Um tocador de mentira: anota o que pediram e anda com o relógio falso. */
class FakePlayer implements MusicPlayer {
  onEnded: (() => void) | null = null;
  calls: string[] = [];
  opens = true;
  playing: { id: string; from: number; since: number } | null = null;
  /** O computador dormiu, ou a saída de som sumiu: o arquivo não anda. */
  frozen: number | null = null;

  async play(id: string, at: number): Promise<boolean> {
    this.calls.push(`play ${id} @${Math.round(at * 10) / 10}`);
    this.playing = this.opens ? { id, from: at, since: Date.now() } : null;
    return this.opens;
  }
  ramp(gain: number, seconds: number): void {
    this.calls.push(`ramp ${Math.round(gain * 1000) / 1000} ${seconds}s`);
  }
  stop(): void {
    this.calls.push("stop");
    this.playing = null;
  }
  position(): number | null {
    return this.playing && (this.frozen ?? this.playing.from + (Date.now() - this.playing.since) / 1000);
  }
  /** O que pediram desde a última leitura. */
  take(): string[] {
    return this.calls.splice(0);
  }
}

const HERE = { inside: true, speaking: false, quiet: false };
const AWAY = { ...HERE, inside: false };

let player: FakePlayer;
let music: LoungeMusic;
/** A página chama `update` a cada 100 ms. */
async function pass(ms: number, scene = HERE): Promise<void> {
  for (let left = ms; left > 0; left -= 100) {
    music.update(scene);
    await vi.advanceTimersByTimeAsync(Math.min(100, left));
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
  player = new FakePlayer();
  music = new LoungeMusic(player);
  music.setPrefs({ on: true, volume: VOLUME });
  music.sync({ track: first!.id, at: 60 });
});
afterEach(() => {
  music.dispose();
  vi.useRealTimers();
});

/** Já no lounge há um tempo, com a música no volume dela. */
async function settle(): Promise<void> {
  await pass(2000);
  player.take();
}

describe("a música do lounge para quem está nele (#125)", () => {
  it("fora do lounge, nada toca; ao entrar, a faixa de agora, no ponto dela, sobe em 1,5 s, uma vez só", async () => {
    await pass(10_000, AWAY);
    expect(player.take()).toEqual([]);
    await pass(3000);
    expect(player.take()).toEqual([`play ${first!.id} @70`, `ramp ${VOLUME} 1.5s`]);
  });

  it("ao sair, some em 2,5 s e só então para", async () => {
    await settle();
    await pass(2400, AWAY);
    expect(player.take()).toEqual(["ramp 0 2.5s"]);
    await pass(200, AWAY);
    expect(player.take()).toEqual(["stop"]);
  });

  it("voltando enquanto ela some, sobe de novo sem recomeçar", async () => {
    await settle();
    await pass(1000, AWAY);
    await pass(5000);
    expect(player.take()).toEqual(["ramp 0 2.5s", `ramp ${VOLUME} 1.5s`]);
  });

  it("sair antes de o arquivo abrir não deixa nada tocando", async () => {
    music.update(HERE);
    music.update(AWAY);
    await pass(3000, AWAY);
    expect(player.take()).toEqual([`play ${first!.id} @60`, "stop"]);
    expect(player.playing).toBeNull();
  });
});

describe("quando ela abaixa e quando se cala (#125)", () => {
  it("com alguém falando, um quarto do volume; volta 1 s depois da última fala", async () => {
    await settle();
    await pass(500, { ...HERE, speaking: true });
    await pass(300);
    await pass(500, { ...HERE, speaking: true });
    expect(player.take()).toEqual([`ramp ${VOLUME / 4} 0.3s`]);
    await pass(800);
    expect(player.take()).toEqual([]);
    await pass(400);
    expect(player.take()).toEqual([`ramp ${VOLUME} 1.5s`]);
  });

  it("entrando com alguém falando, já começa baixa", async () => {
    await pass(2000, { ...HERE, speaking: true });
    expect(player.take()).toEqual([`play ${first!.id} @60`, `ramp ${VOLUME / 4} 1.5s`]);
  });

  it("mutar todos, Ocupado ou a janela escondida: cala em 0,3 s; depois volta na faixa de agora", async () => {
    await settle();
    await pass(5000, { ...HERE, quiet: true });
    expect(player.take()).toEqual(["ramp 0 0.3s", "stop"]);
    await pass(1000);
    expect(player.take()).toEqual([`play ${first!.id} @67`, `ramp ${VOLUME} 1.5s`]);
  });

  it("calar enquanto ela some ao sair não espera os 2,5 s", async () => {
    await settle();
    await pass(500, AWAY);
    await pass(400, { ...AWAY, quiet: true });
    expect(player.take()).toEqual(["ramp 0 2.5s", "ramp 0 0.3s", "stop"]);
  });

  it("desligar cala em 0,3 s, ligar volta, e o volume vale na hora", async () => {
    await settle();
    music.setPrefs({ on: false, volume: VOLUME });
    await pass(400);
    expect(player.take()).toEqual(["ramp 0 0.3s", "stop"]);
    music.setPrefs({ on: true, volume: VOLUME });
    await pass(100);
    expect(player.take().at(-1)).toBe(`ramp ${VOLUME} 1.5s`);
    music.setPrefs({ on: true, volume: 0.8 });
    expect(player.take()).toEqual(["ramp 0.8 0.05s"]);
  });
});

describe("a troca de faixa (#125)", () => {
  it("alguém passou: a de agora some em 0,3 s, e a nova sobe em 0,5 s, no ponto dela", async () => {
    await settle();
    music.sync({ track: second!.id, at: 0 });
    await pass(1000);
    expect(player.take()).toEqual(["ramp 0 0.3s", `play ${second!.id} @0.3`, `ramp ${VOLUME} 0.5s`]);
  });

  it("duas trocas seguidas: só a última toca", async () => {
    await settle();
    music.sync({ track: second!.id, at: 0 });
    await pass(100);
    music.sync({ track: third!.id, at: 0 });
    await pass(1000);
    expect(player.take()).toEqual(["ramp 0 0.3s", `play ${third!.id} @0.2`, `ramp ${VOLUME} 0.5s`]);
  });

  it("a troca enquanto o arquivo ainda abre começa pela nova", async () => {
    music.update(HERE);
    music.sync({ track: second!.id, at: 0 });
    await pass(1000);
    expect(player.take()).toEqual([`play ${first!.id} @60`, `play ${second!.id} @0`, `ramp ${VOLUME} 1.5s`]);
  });

  it("saindo no meio da troca, nada volta a tocar", async () => {
    await settle();
    music.sync({ track: second!.id, at: 0 });
    await pass(100);
    await pass(5000, AWAY);
    expect(player.take().filter((call) => call.startsWith("play"))).toEqual([]);
    expect(player.playing).toBeNull();
  });

  it("fora do lounge, só guarda; quem volta enquanto a antiga some vai para a nova", async () => {
    await pass(500, AWAY);
    music.sync({ track: second!.id, at: 0 });
    await pass(2000, AWAY);
    expect(player.take()).toEqual([]);
    await settle();
    await pass(300, AWAY);
    music.sync({ track: third!.id, at: 0 });
    await pass(300, AWAY);
    player.take();
    await pass(1000);
    expect(player.take()).toEqual(["ramp 0 0.3s", `play ${third!.id} @0.6`, `ramp ${VOLUME} 0.5s`]);
  });

  it("no fim da faixa entra a próxima, sem ninguém avisar, mesmo que o arquivo acabe um instante antes da conta", async () => {
    music.sync({ track: first!.id, at: first!.seconds - 5 });
    await pass(4800);
    player.take();
    player.onEnded!();
    await pass(1000);
    expect(player.take()).toEqual([`play ${second!.id} @0`, `ramp ${VOLUME} 0.5s`]);
  });

  it("depois da última volta a primeira", async () => {
    const last = LOUNGE_TRACKS.at(-1)!;
    music.sync({ track: last.id, at: last.seconds - 2 });
    await pass(2100);
    player.take();
    player.onEnded!();
    await pass(100);
    expect(player.take()[0]).toBe(`play ${first!.id} @0.1`);
  });

  it("a conexão que voltou na mesma faixa não a recomeça", async () => {
    await settle();
    music.sync({ track: first!.id, at: 62.5 });
    await pass(1000);
    expect(player.take()).toEqual([]);
  });
});

describe("o que pode dar errado (#125)", () => {
  it("o computador dormiu: volta para o ponto de agora", async () => {
    await pass(40_000);
    player.take();
    player.frozen = 100;
    vi.setSystemTime(Date.now() + 70_000);
    await pass(200);
    player.frozen = null;
    await pass(1000);
    expect(player.take()).toEqual(["ramp 0 0.3s", `play ${second!.id} @${Math.round((60 + 40 + 70 + 0.3 - first!.seconds) * 10) / 10}`, `ramp ${VOLUME} 0.5s`]);
  });

  it("um arquivo que não abre dá silêncio, e só tenta de novo depois de 30 s, na próxima entrada ou na próxima faixa", async () => {
    player.opens = false;
    await pass(29_000);
    expect(player.take()).toEqual([`play ${first!.id} @60`]);
    await pass(2000);
    expect(player.take()).toEqual([`play ${first!.id} @90`]);
    await pass(500, AWAY);
    await pass(500);
    expect(player.take()).toHaveLength(1);
    player.opens = true;
    music.sync({ track: second!.id, at: 0 });
    await pass(500);
    expect(player.take()).toEqual([`play ${second!.id} @0`, `ramp ${VOLUME} 1.5s`]);
  });

  it("um som que não anda não fica recomeçando sem parar", async () => {
    player.frozen = 60;
    await pass(29_000);
    expect(player.take().filter((call) => call.startsWith("play"))).toHaveLength(1);
  });

  it("uma faixa que este app não conhece, ou um servidor sem música: silêncio", async () => {
    await settle();
    music.sync({ track: "nova-demais", at: 0 });
    await pass(1000);
    expect(player.take()).toEqual(["ramp 0 0.3s", "stop"]);
    expect(music.now()).toBeNull();
    music.sync({ track: second!.id, at: 0 });
    await settle();
    music.sync(null);
    await pass(1000);
    expect(player.take()).toEqual(["ramp 0 0.3s", "stop"]);
  });

  it("o cartão sabe a faixa e o ponto dela mesmo com a música desligada", async () => {
    music.setPrefs({ on: false, volume: VOLUME });
    await pass(10_000);
    expect(player.take()).toEqual([]);
    expect(music.now()).toEqual({ track: first, at: 70 });
  });

  it("sair do escritório para tudo", async () => {
    await settle();
    music.dispose();
    expect(player.take()).toEqual(["stop"]);
    music.update(HERE);
    await vi.advanceTimersByTimeAsync(5000);
    expect(player.take()).toEqual([]);
  });
});
