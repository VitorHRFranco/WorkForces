import { describe, expect, it } from "vitest";
import { REMOTE_BYTES_PER_SECOND, REMOTE_CHUNK, REMOTE_COALESCE_MS, REMOTE_QUEUE_MAX, RemoteInput } from "../src/office/remote-input";
import { SendBudget } from "../src/office/send-budget";

const A = "0b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4b";
const B = "1b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4b";

function make() {
  let now = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const sent: [string, string][] = [];
  let open = true;
  const input = new RemoteInput(
    (agentId, data) => {
      if (!open) return false;
      sent.push([agentId, data]);
      return true;
    },
    (fn, ms) => timers.push({ at: now + ms, fn }),
    () => now,
  );
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > until) break;
      timers.shift();
      now = next.at;
      next.fn();
    }
    now = until;
  };
  return { input, sent, advance, setOpen: (value: boolean) => (open = value), now: () => now };
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

describe("RemoteInput (#73)", () => {
  it("uma tecla depois de uma pausa sai na hora (#94)", () => {
    const { input, sent, advance } = make();
    input.push(A, "o");
    expect(sent).toEqual([[A, "o"]]);
    advance(REMOTE_COALESCE_MS);
    input.push(A, "i");
    expect(sent).toEqual([[A, "o"], [A, "i"]]);
  });

  it("as teclas de uma rajada vão juntas, na ordem", () => {
    const { input, sent, advance } = make();
    for (const key of "oi\r") input.push(A, key);
    expect(sent).toEqual([[A, "o"]]);
    advance(REMOTE_COALESCE_MS);
    expect(sent).toEqual([[A, "o"], [A, "i\r"]]);
  });

  it("teclas sem parar nunca passam do limite de mensagens por segundo, e nenhuma se perde", () => {
    const { input, sent, advance, now } = make();
    const budget = new SendBudget();
    let typed = "";
    let counted = 0;
    for (let i = 0; i < 100; i++) {
      const key = String(i % 10);
      typed += key;
      input.push(A, key);
      for (; counted < sent.length; counted++) expect(budget.allow("input", now())).toBe(true);
      advance(10);
      for (; counted < sent.length; counted++) expect(budget.allow("input", now())).toBe(true);
    }
    advance(100);
    expect(sent.map(([, data]) => data).join("")).toBe(typed);
  });

  it("cada mensagem cabe em 4096 bytes, mesmo com acentos e emoji", () => {
    const { input, sent, advance } = make();
    input.push(A, "é".repeat(REMOTE_CHUNK) + "😀".repeat(REMOTE_CHUNK));
    advance(5_000);
    expect(sent.every(([, data]) => bytes(data) <= 4096)).toBe(true);
    expect(sent.map(([, data]) => data).join("")).toBe("é".repeat(REMOTE_CHUNK) + "😀".repeat(REMOTE_CHUNK));
  });

  it("uma colagem grande sai no ritmo do servidor (menos de 16 KB por segundo), sem perder nada", () => {
    const { input, sent, advance } = make();
    const text = "a".repeat(40 * 1024);
    input.push(A, text);
    advance(999);
    const firstSecond = sent.reduce((sum, [, data]) => sum + bytes(data), 0);
    expect(firstSecond).toBeLessThanOrEqual(REMOTE_BYTES_PER_SECOND);
    expect(REMOTE_BYTES_PER_SECOND).toBeLessThan(16 * 1024);
    advance(10_000);
    expect(sent.map(([, data]) => data).join("")).toBe(text);
  });

  it("o que passa do tamanho da fila se perde; trocar de agente descarta o que era do outro", () => {
    const { input, sent, advance, setOpen } = make();
    setOpen(false);
    input.push(A, "x".repeat(REMOTE_QUEUE_MAX + 100));
    setOpen(true);
    input.push(B, "b");
    advance(60_000);
    expect(sent.every(([agentId]) => agentId === B)).toBe(true);
    input.push(B, "y".repeat(REMOTE_QUEUE_MAX + 100));
    advance(60_000);
    expect(sent.map(([, data]) => data).join("").length).toBe(1 + REMOTE_QUEUE_MAX);
  });

  it("conexão fechada: tenta de novo depois, e clear() esquece tudo", () => {
    const { input, sent, advance, setOpen } = make();
    setOpen(false);
    input.push(A, "oi");
    advance(100);
    expect(sent).toEqual([]);
    setOpen(true);
    advance(1_000);
    expect(sent).toEqual([[A, "oi"]]);
    input.push(A, "t");
    input.push(A, "chau");
    input.clear();
    advance(1_000);
    expect(sent).toEqual([[A, "oi"], [A, "t"]]);
  });
});
