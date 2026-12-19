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
  __typing?: { pressedAt: number; shown: number[]; frames: number[]; next: number };
}

/** Anota a hora de cada tecla e de cada quadro, e quando a tecla numerada (fake-agent.mjs, "medir") ficou na tela. */
export async function watchTyping(page: Page, source: "own" | "desk"): Promise<void> {
  await page.evaluate((from) => {
    const target = window as unknown as MeasuringWindow;
    const state = { pressedAt: 0, shown: [] as number[], frames: [] as number[], next: 1 };
    target.__typing = state;
    window.addEventListener("keydown", () => (state.pressedAt = performance.now()), true);
    const onFrame = (lines: readonly (readonly [number, string])[]) => {
      state.frames.push(performance.now());
      if (!lines.some(([, text]) => text.includes(`tecla ${state.next}:`))) return;
      state.next++;
      const pressedAt = state.pressedAt;
      // O quadro que chega é desenhado no próximo requestAnimationFrame; no seguinte, ele já está na tela.
      requestAnimationFrame(() => requestAnimationFrame(() => state.shown.push(performance.now() - pressedAt)));
    };
    if (from === "own") {
      target.workforces.agents.onEvent((event) => {
        if (event.type === "frame") onFrame(event.frame.lines);
      });
    } else {
      target.workforces.socket.onEvent((_id, event) => {
        if (event.type !== "message") return;
        const message = JSON.parse(event.data) as { type: string; lines: [number, string][] };
        if (message.type === "frame") onFrame(message.lines);
      });
    }
  }, source);
}

/** Aperta `keys` teclas, uma depois de a anterior aparecer, com uma pausa irregular entre elas (como quem digita). */
export async function measureTyping(page: Page, keys: number): Promise<Latency> {
  const before = await page.evaluate(() => (window as unknown as MeasuringWindow).__typing!.shown.length);
  for (let i = 1; i <= keys; i++) {
    await page.keyboard.press("a");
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
