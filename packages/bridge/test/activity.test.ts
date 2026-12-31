import { describe, expect, it } from "vitest";
import { ActivityTracker } from "../src/mirror/activity.js";

describe("ActivityTracker", () => {
  it("começa parado e só avisa nas transições", () => {
    const tracker = new ActivityTracker(3000);
    expect(tracker.state).toBe("idle");
    expect(tracker.poll(0)).toBeNull();
    tracker.markChanged(1000);
    expect(tracker.poll(1000)).toBe("working");
    expect(tracker.poll(2000)).toBeNull();
    expect(tracker.poll(4001)).toBe("idle");
    expect(tracker.state).toBe("idle");
  });

  it("o programa que diz que trabalha segue trabalhando com a tela parada, até dizer que acabou (#172)", () => {
    const tracker = new ActivityTracker(3000);
    tracker.markChanged(0);
    tracker.busy = true;
    expect(tracker.poll(0)).toBe("working");
    expect(tracker.poll(60_000)).toBeNull();
    tracker.busy = false;
    expect(tracker.poll(60_100)).toBe("idle");
  });

  it("um programa que trava dizendo que trabalha não fica assim para sempre (#172)", () => {
    const tracker = new ActivityTracker(3000);
    tracker.markChanged(0);
    tracker.busy = true;
    tracker.poll(0);
    expect(tracker.poll(30 * 60_000)).toBe("idle");
  });
});
