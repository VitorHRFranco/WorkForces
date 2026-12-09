import { describe, expect, it } from "vitest";
import { TYPING_TTL_MS, TypingTracker } from "../src/realtime/typing.js";

describe("quem está digitando no chat (#57)", () => {
  it("start e stop dizem só quando o estado muda", () => {
    const tracker = new TypingTracker(() => 0);
    expect(tracker.start(7)).toBe(true);
    expect(tracker.start(7)).toBe(false);
    expect(tracker.stop(7)).toBe(true);
    expect(tracker.stop(7)).toBe(false);
  });

  it("o digitando vence 6 s depois do último start, e quem venceu pode começar de novo", () => {
    const clock = { now: 1_000 };
    const tracker = new TypingTracker(() => clock.now);
    tracker.start(7);
    clock.now += 4_000;
    tracker.start(7); // o "ainda estou digitando" renova o prazo
    clock.now += TYPING_TTL_MS - 1;
    expect(tracker.expired()).toEqual([]);
    clock.now += 1;
    expect(tracker.expired()).toEqual([7]);
    expect(tracker.expired()).toEqual([]);
    expect(tracker.start(7)).toBe(true);
  });
});
