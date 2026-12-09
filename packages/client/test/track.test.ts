import { describe, expect, it } from "vitest";
import { BUFFER_PX, MAX_WAIT_MS, SNAP_PX, Track, WALK_SPEED } from "../src/game/track";

const FRAME_MS = 1000 / 144;

/** Gerador com semente: a mesma "rede" em toda execução. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Arrival {
  at: number;
  x: number;
  moving: boolean;
}

/**
 * Alguém anda para a direita a 120 px/s de 0 a `walkMs` e para. Manda a posição como o MoveSender (no primeiro quadro, depois a
 * cada 100 ms mais o resto do quadro, e uma vez ao parar), e cada mensagem chega 40 ms mais até `jitterMs` depois.
 */
function walkArrivals(walkMs: number, jitterMs: number, seed = 1): Arrival[] {
  const random = seeded(seed);
  const sends: { t: number; x: number; moving: boolean }[] = [];
  for (let t = 0; t < walkMs; t += 100 + random() * 16) sends.push({ t, x: Math.round((WALK_SPEED * t) / 1000), moving: true });
  sends.push({ t: walkMs, x: Math.round((WALK_SPEED * walkMs) / 1000), moving: false });
  // Uma conexão só: as mensagens não passam umas pelas outras.
  let previous = 0;
  return sends.map((send) => {
    previous = Math.max(previous, send.t + 40 + random() * jitterMs);
    return { at: previous, x: send.x, moving: send.moving };
  });
}

/** Desenha quadro a quadro, a 144 Hz, o que chega; devolve a posição e se andou, por quadro. */
function play(arrivals: Arrival[], untilMs: number) {
  const track = new Track();
  track.push(0, 0);
  const frames: { t: number; x: number; walking: boolean }[] = [];
  let next = 0;
  let moving = false;
  for (let t = FRAME_MS; t < untilMs; t += FRAME_MS) {
    while (next < arrivals.length && arrivals[next]!.at <= t) {
      track.push(arrivals[next]!.x, 0);
      moving = arrivals[next]!.moving;
      next++;
    }
    const at = track.step(FRAME_MS, moving)!;
    frames.push({ t, x: at.x, walking: at.walking });
  }
  return frames;
}

describe("Track: o outro jogador segue o caminho na velocidade de andar (#58)", () => {
  it("sem nada recebido não há onde desenhar; a primeira posição vale na hora", () => {
    const track = new Track();
    expect(track.step(16, false)).toBeNull();
    track.push(40, 50);
    expect(track.step(16, false)).toEqual({ x: 40, y: 50, walking: false, dir: null });
    expect(track.last()).toEqual({ x: 40, y: 50 });
  });

  for (const jitterMs of [0, 40, 80]) {
    it(`com a rede variando ${jitterMs} ms, anda a 120 px/s sem parar no meio e sem pulo`, () => {
      for (let seed = 1; seed <= 10; seed++) expectSmooth(play(walkArrivals(3000, jitterMs, seed), 4500));
    });
  }

  function expectSmooth(frames: ReturnType<typeof play>): void {
    const start = frames.findIndex((frame) => frame.walking);
    const end = frames.findLastIndex((frame) => frame.walking);
    expect(start).toBeGreaterThan(0);
    const steps = frames.slice(start, end + 1).map((frame, i, all) => (i === 0 ? frame.x - frames[start - 1]!.x : frame.x - all[i - 1]!.x));
    const perFrame = (WALK_SPEED * FRAME_MS) / 1000;
    // Nenhum quadro parado nem andando para trás no meio da caminhada, e nenhum salto.
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThanOrEqual(perFrame * 2 + 1e-9);
    // Quase toda a caminhada na velocidade de andar exata.
    const exact = steps.filter((step) => Math.abs(step - perFrame) < 1e-6).length;
    expect(exact / steps.length).toBeGreaterThan(0.9);
    // Chega exatamente onde a pessoa parou, e para.
    expect(frames.at(-1)).toMatchObject({ x: 360, walking: false });
  }

  it("ao sair do parado espera juntar folga, mas não mais que 200 ms", () => {
    const track = new Track();
    track.push(0, 0);
    track.push(2, 0);
    let waited = 0;
    while (!track.step(10, true)!.walking) waited += 10;
    expect(waited).toBe(MAX_WAIT_MS);
    const other = new Track();
    other.push(0, 0);
    other.push(BUFFER_PX, 0);
    expect(other.step(10, true)!.walking).toBe(true);
  });

  it("quem já parou não espera folga: vai direto ao ponto final", () => {
    const track = new Track();
    track.push(0, 0);
    track.push(6, 0);
    const at = track.step(25, false)!;
    expect(at).toEqual({ x: 3, y: 0, walking: true, dir: "right" });
    expect(track.step(1000, false)).toEqual({ x: 6, y: 0, walking: true, dir: "right" });
    expect(track.step(10, false)).toEqual({ x: 6, y: 0, walking: false, dir: null });
  });

  it("atrasado, acelera até 2×; muito longe, pula direto", () => {
    const track = new Track();
    track.push(0, 0);
    track.push(0, 100);
    const at = track.step(100, false)!;
    expect(at.y).toBeGreaterThan(12);
    expect(at.y).toBeLessThanOrEqual(24);
    expect(at.dir).toBe("down");
    const far = new Track();
    far.push(0, 0);
    far.push(SNAP_PX + 1, 0);
    expect(far.step(10, true)).toEqual({ x: SNAP_PX + 1, y: 0, walking: false, dir: null });
  });

  it("segue a esquina pelo caminho, sem cortar, e na diagonal olha para o lado como quem anda", () => {
    const track = new Track();
    track.push(0, 0);
    track.push(0, 10);
    track.push(10, 10);
    expect(track.step(125, false)).toMatchObject({ x: 5, y: 10, dir: "right" });
    const diagonal = new Track();
    diagonal.push(0, 0);
    diagonal.push(-10, -10);
    expect(diagonal.step(50, false)!.dir).toBe("left");
  });
});
