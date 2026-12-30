import type { Page } from "@playwright/test";
import type { AppBridge } from "@workforces/protocol";

export interface Latency {
  median: number;
  p95: number;
  worst: number;
}

/** Os intervalos (ms) entre os quadros que chegaram à página. */
export interface FrameGaps {
  count: number;
  perSecond: number;
  worst: number;
}

/** O que a medição deixa na página. `source`: os quadros do próprio agente (canal local) ou os da mesa de um colega (escritório). */
interface MeasuringWindow {
  workforces: AppBridge;
  __typing?: { pressedAt: number; shown: number[]; frames: number[]; next: number; what: Measured; back: number };
}

/** O que se mede: a tecla ou o passo da roda que o agente de brinquedo devolve numerado, ou o histórico que a ponte rola (#170). */
export type Measured = "tecla" | "rolagem" | "historico";

/** Anota a hora de cada tecla (ou toque da roda) e de cada quadro, e quando a resposta (fake-agent.mjs, "medir") ficou na tela. */
export async function watchTyping(page: Page, source: "own" | "desk", measured: Measured = "tecla"): Promise<void> {
  await page.evaluate(([from, what]) => {
    const target = window as unknown as MeasuringWindow;
    if (target.__typing) {
      // Os ouvintes já estão na página: só muda o que se mede.
      Object.assign(target.__typing, { what, next: 1 });
      return;
    }
    const state = { pressedAt: 0, shown: [] as number[], frames: [] as number[], next: 1, what, back: 0 };
    target.__typing = state;
    for (const event of ["keydown", "wheel"]) window.addEventListener(event, () => (state.pressedAt = performance.now()), { capture: true, passive: true });
    const onFrame = ({ lines, back = 0 }: { lines: readonly (readonly [number, string])[]; back?: number }) => {
      state.frames.push(performance.now());
      const scrolled = back !== state.back;
      state.back = back;
      if (state.what === "historico" ? !scrolled : !lines.some(([, text]) => text.includes(`${state.what} ${state.next}:`))) return;
      state.next++;
      const pressedAt = state.pressedAt;
      // O quadro que chega é desenhado no próximo requestAnimationFrame; no seguinte, ele já está na tela.
      requestAnimationFrame(() => requestAnimationFrame(() => state.shown.push(performance.now() - pressedAt)));
    };
    if (from === "own") {
      target.workforces.agents.onEvent((event) => {
        if (event.type === "frame") onFrame(event.frame);
      });
    } else {
      target.workforces.socket.onEvent((_id, event) => {
        if (event.type !== "message") return;
        const message = JSON.parse(event.data) as { type: string; lines: [number, string][]; back?: number };
        if (message.type === "frame") onFrame(message);
      });
    }
  }, [source, measured] as const);
}

/** Aperta `keys` teclas (ou o que `act` fizer), uma depois de a anterior aparecer, com uma pausa irregular entre elas (como quem digita). */
export async function measureTyping(page: Page, keys: number, act: () => Promise<void> = () => page.keyboard.press("a")): Promise<Latency> {
  const before = await page.evaluate(() => (window as unknown as MeasuringWindow).__typing!.shown.length);
  for (let i = 1; i <= keys; i++) {
    await act();
    await page.waitForFunction((n) => (window as unknown as MeasuringWindow).__typing!.shown.length >= n, before + i);
    await page.waitForTimeout(60 + ((i * 37) % 90));
  }
  const shown = (await page.evaluate((from) => (window as unknown as MeasuringWindow).__typing!.shown.slice(from), before)).sort((a, b) => a - b);
  const at = (share: number) => Math.round(shown[Math.min(shown.length - 1, Math.floor(shown.length * share))]!);
  return { median: at(0.5), p95: at(0.95), worst: at(1) };
}

/** Os quadros que chegaram durante `ms`. */
export async function measureFrames(page: Page, ms: number): Promise<FrameGaps> {
  await page.evaluate(() => ((window as unknown as MeasuringWindow).__typing!.frames.length = 0));
  await page.waitForTimeout(ms);
  const frames = await page.evaluate(() => (window as unknown as MeasuringWindow).__typing!.frames);
  const gaps = frames.slice(1).map((at, i) => at - frames[i]!);
  return { count: frames.length, perSecond: Math.round((frames.length / ms) * 1_000), worst: Math.round(Math.max(0, ...gaps)) };
}
