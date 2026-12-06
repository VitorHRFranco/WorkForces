import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settle, throttle } from "../src/customize/pace";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("throttle (arrastar a Outra cor)", () => {
  it("a primeira sai na hora; numa rajada, no máximo uma a cada intervalo, e a última nunca se perde", () => {
    const calls: number[] = [];
    const pace = throttle<number>((value) => calls.push(value), 100);
    pace.push(1);
    expect(calls).toEqual([1]);
    for (let i = 2; i <= 10; i++) {
      vi.advanceTimersByTime(20);
      pace.push(i);
    }
    // 180 ms de rajada: saiu a 1 e, aos 100 ms, a última até ali (5).
    expect(calls).toEqual([1, 5]);
    vi.advanceTimersByTime(100);
    expect(calls).toEqual([1, 5, 10]);
  });

  it("flush manda já o que está pendente; cancel descarta", () => {
    const calls: number[] = [];
    const pace = throttle<number>((value) => calls.push(value), 100);
    pace.push(1);
    pace.push(2);
    pace.flush();
    expect(calls).toEqual([1, 2]);
    pace.push(3);
    pace.cancel();
    vi.advanceTimersByTime(500);
    expect(calls).toEqual([1, 2]);
  });
});

describe("settle (as miniaturas)", () => {
  it("depois de um sossego sai na hora; numa rajada, só a última, quando a rajada para", () => {
    const calls: string[] = [];
    const pace = settle<string>((value) => calls.push(value), 250);
    pace.push("a");
    expect(calls).toEqual(["a"]);
    for (const value of ["b", "c", "d"]) {
      vi.advanceTimersByTime(50);
      pace.push(value);
    }
    expect(calls).toEqual(["a"]);
    vi.advanceTimersByTime(249);
    expect(calls).toEqual(["a"]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["a", "d"]);
    vi.advanceTimersByTime(1000);
    pace.push("e");
    expect(calls).toEqual(["a", "d", "e"]);
  });

  it("cancel descarta a pendente", () => {
    const calls: string[] = [];
    const pace = settle<string>((value) => calls.push(value), 250);
    pace.push("a");
    pace.push("b");
    pace.cancel();
    vi.advanceTimersByTime(1000);
    expect(calls).toEqual(["a"]);
  });
});
