import { ARRIVE_PX } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { STUCK_MS, STUCK_PX, routeStep, walkTick, type AutoWalk, stopsWalk, UntilReady } from "../src/game/route";

describe("routeStep", () => {
  it("anda rumo ao próximo ponto na velocidade pedida", () => {
    const step = routeStep([{ x: 10, y: 0 }], { x: 0, y: 0 }, 120);
    expect(step.velocity.x).toBeCloseTo(120);
    expect(step.velocity.y).toBeCloseTo(0);
    expect(step.done).toBe(false);
    expect(step.route).toEqual([{ x: 10, y: 0 }]);
  });

  it("descarta o ponto já alcançado e segue para o seguinte", () => {
    const step = routeStep(
      [
        { x: 10, y: 0 },
        { x: 10, y: 20 },
      ],
      { x: 9, y: 0 },
      120,
    );
    expect(step.velocity.y).toBeGreaterThan(0);
    // Do (9, 0) ao (10, 20): quase reto para baixo (o 1 px de lado dá uns 6 px/s em x).
    expect(Math.abs(step.velocity.x)).toBeLessThan(step.velocity.y / 10);
    expect(Math.hypot(step.velocity.x, step.velocity.y)).toBeCloseTo(120);
    expect(step.route).toEqual([{ x: 10, y: 20 }]);
    expect(step.done).toBe(false);
  });

  it("termina parado ao chegar no último ponto", () => {
    const step = routeStep([{ x: 10, y: 0 }], { x: 9, y: 1 }, 120);
    expect(step.done).toBe(true);
    expect(step.velocity).toEqual({ x: 0, y: 0 });
    expect(step.route).toEqual([]);
  });

  it("rota vazia já está feita", () => {
    expect(routeStep([], { x: 0, y: 0 }, 120)).toEqual({ velocity: { x: 0, y: 0 }, route: [], done: true });
  });

  it("não muda a rota recebida", () => {
    const route = [
      { x: 10, y: 0 },
      { x: 10, y: 20 },
    ];
    routeStep(route, { x: 10, y: 0 }, 120);
    expect(route).toHaveLength(2);
  });

  it("as constantes do plano", () => {
    expect(ARRIVE_PX).toBe(3);
    expect(STUCK_MS).toBe(600);
    expect(STUCK_PX).toBe(2);
  });
});

describe("walkTick (o update da caminhada)", () => {
  const walk = (progress: AutoWalk["progress"]): AutoWalk => ({ route: [{ x: 100, y: 0 }], progress });

  it("uma tecla de direção apertada cancela na hora", () => {
    const tick = walkTick(walk({ at: { x: 0, y: 0 }, time: 0 }), true, { x: 0, y: 0 }, 10, 120);
    expect(tick.walk).toBeNull();
    expect(tick.velocity).toEqual({ x: 0, y: 0 });
  });

  it("sem tecla do jogo (teclado desligado no chat ou num modal), segue andando", () => {
    const tick = walkTick(walk({ at: { x: 0, y: 0 }, time: 0 }), false, { x: 0, y: 0 }, 10, 120);
    expect(tick.walk).not.toBeNull();
    expect(tick.velocity.x).toBeCloseTo(120);
  });

  it("o primeiro passo marca o ponto de partida do progresso", () => {
    const tick = walkTick(walk(null), false, { x: 5, y: 0 }, 1000, 120);
    expect(tick.walk?.progress).toEqual({ at: { x: 5, y: 0 }, time: 1000 });
  });

  it("andar STUCK_PX renova o progresso", () => {
    const tick = walkTick(walk({ at: { x: 0, y: 0 }, time: 0 }), false, { x: 2, y: 0 }, 500, 120);
    expect(tick.walk?.progress).toEqual({ at: { x: 2, y: 0 }, time: 500 });
  });

  it("empurrado (sem andar STUCK_PX em STUCK_MS), cancela", () => {
    expect(walkTick(walk({ at: { x: 0, y: 0 }, time: 0 }), false, { x: 1, y: 0 }, 599, 120).walk).not.toBeNull();
    const tick = walkTick(walk({ at: { x: 0, y: 0 }, time: 0 }), false, { x: 1, y: 0 }, 600, 120);
    expect(tick.walk).toBeNull();
    expect(tick.velocity).toEqual({ x: 0, y: 0 });
  });

  it("ao chegar, termina parado", () => {
    const tick = walkTick(walk({ at: { x: 99, y: 0 }, time: 0 }), false, { x: 99, y: 0 }, 10, 120);
    expect(tick.walk).toBeNull();
    expect(tick.velocity).toEqual({ x: 0, y: 0 });
  });

  it("não muda a caminhada recebida", () => {
    const before = walk({ at: { x: 0, y: 0 }, time: 0 });
    walkTick(before, false, { x: 5, y: 0 }, 10, 120);
    expect(before.progress).toEqual({ at: { x: 0, y: 0 }, time: 0 });
  });
});

describe("teclas que interrompem a caminhada (#62)", () => {
  it("setas e WASD interrompem; outras teclas não", () => {
    for (const code of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"]) expect(stopsWalk(code)).toBe(true);
    for (const code of ["Digit1", "Enter", "Space", "KeyQ", "Escape"]) expect(stopsWalk(code)).toBe(false);
  });
});

describe("UntilReady (#67)", () => {
  it("antes de pronto guarda só o último pedido; ao ficar pronto devolve ele uma vez; depois, executa na hora", () => {
    const gate = new UntilReady<number>();
    expect(gate.offer(1)).toBe(false);
    expect(gate.offer(2)).toBe(false);
    expect(gate.ready()).toBe(2);
    expect(gate.ready()).toBeNull();
    expect(gate.offer(3)).toBe(true);
  });
});
