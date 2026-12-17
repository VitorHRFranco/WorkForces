import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OscStatus, type OscState } from "../src/ai/osc-status.js";
import { Attention } from "../src/claude/attention.js";

const read = (...chunks: string[]): OscState[] => {
  const seen: OscState[] = [];
  const osc = new OscStatus((state) => seen.push(state));
  for (const chunk of chunks) osc.push(chunk);
  return seen;
};

describe("o estado que o Codex e o Antigravity dizem no terminal (OSC 7501, #9)", () => {
  it("lê o estado, terminado por BEL ou por ESC \\, no meio de outra saída", () => {
    expect(read("a\x1b]7501;state=working:app=codex\x07b\x1b]7501;state=done:app=antigravity:msg=b2s=\x1b\\c")).toEqual(["working", "done"]);
  });

  it("partido em qualquer ponto, dá no mesmo", () => {
    const text = "x\x1b[0m\x1b]7501;state=blocked:kind=permission:app=codex\x1b\\y";
    for (let i = 1; i < text.length; i++) expect(read(text.slice(0, i), text.slice(i)), `corte ${i}`).toEqual(["blocked"]);
    expect(read(...text)).toEqual(["blocked"]);
  });

  it("ignora outras sequências e estados que não conhece", () => {
    expect(read("\x1b]0;state=done\x07\x1b]7501;state=clear\x07\x1b]75010;state=done\x07\x1b]8;;http://x\x1b\\")).toEqual([]);
  });

  it("uma sequência que não fecha é largada, e a seguinte vale", () => {
    expect(read(`\x1b]7501;state=done:msg=${"a".repeat(10_000)}`, "\x1b]7501;state=idle\x07")).toEqual(["idle"]);
  });
});

describe("o aviso a partir desse estado", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const make = () => {
    const sent: (string | null)[] = [];
    return { sent, attention: new Attention((kind) => sent.push(kind)) };
  };

  it("terminou avisa; voltar a trabalhar apaga; parado não apaga", () => {
    const { sent, attention } = make();
    for (const state of ["idle", "working", "done", "idle"] as const) attention.report(state);
    expect(sent).toEqual(["done"]);
    attention.report("working");
    expect(sent).toEqual(["done", null]);
  });

  it("bloqueado por um instante não avisa; por meio segundo, sim, e resolver apaga", () => {
    const { sent, attention } = make();
    attention.report("blocked");
    vi.advanceTimersByTime(15);
    attention.report("idle");
    vi.advanceTimersByTime(2000);
    expect(sent).toEqual([]);
    attention.report("blocked");
    vi.advanceTimersByTime(600);
    expect(sent).toEqual(["waiting"]);
    attention.report("idle");
    expect(sent).toEqual(["waiting", null]);
  });

  it("o mesmo estado repetido não avisa de novo depois de visto, nem com o dono já respondendo", () => {
    const { sent, attention } = make();
    attention.report("working");
    attention.report("done");
    attention.seen();
    attention.report("done");
    expect(sent).toEqual(["done", null]);
    attention.report("blocked");
    attention.ownerInput();
    vi.advanceTimersByTime(2000);
    expect(sent).toEqual(["done", null]);
  });
});
