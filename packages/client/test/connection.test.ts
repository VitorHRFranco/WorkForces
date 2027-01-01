import { PROTOCOL_VERSION } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OfficeConnection, type SocketLike } from "../src/office/connection";
import { SEND_LIMITS } from "../src/office/send-budget";

/** WebSocket de mentira, já aberto: guarda o que a conexão manda. */
class FakeSocket implements SocketLike {
  static last: FakeSocket | null = null;
  readonly readyState = 1;
  readonly sent: { type: string; agentId?: string }[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;

  constructor() {
    FakeSocket.last = this;
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }

  close(): void {}
}

const handlers = { onMessage: () => {}, onStatus: () => {}, onEnd: () => {} };
const watches = () => FakeSocket.last!.sent.filter((message) => message.type === "watch");

/** Gasta as vagas de watch/unwatch do segundo (o unwatch conta no mesmo limite). */
function exhaust(connection: OfficeConnection): void {
  for (let i = 0; i < SEND_LIMITS.watch; i++) connection.unwatch();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("OfficeConnection: watch descartado pelo limite", () => {
  it("é refeito sozinho quando abre vaga", () => {
    const connection = new OfficeConnection(handlers, () => new FakeSocket());
    connection.start();
    exhaust(connection);
    connection.watch("agente-1");
    expect(watches()).toEqual([]);
    vi.advanceTimersByTime(1_000);
    expect(watches()).toEqual([{ type: "watch", agentId: "agente-1" }]);
    connection.stop();
  });

  it("um watch mais novo substitui o pendente", () => {
    const connection = new OfficeConnection(handlers, () => new FakeSocket());
    connection.start();
    exhaust(connection);
    connection.watch("agente-1");
    connection.watch("agente-2");
    vi.advanceTimersByTime(1_000);
    expect(watches()).toEqual([{ type: "watch", agentId: "agente-2" }]);
    connection.stop();
  });

  it("unwatch e stop cancelam o pendente", () => {
    const connection = new OfficeConnection(handlers, () => new FakeSocket());
    connection.start();
    exhaust(connection);
    connection.watch("agente-1");
    connection.unwatch();
    vi.advanceTimersByTime(2_000);
    expect(watches()).toEqual([]);
    exhaust(connection);
    connection.watch("agente-2");
    connection.stop();
    vi.advanceTimersByTime(2_000);
    expect(watches()).toEqual([]);
  });
});

describe("OfficeConnection: escritório cheio (#68)", () => {
  it("4010 encerra com full, sem religar", () => {
    const ends: string[] = [];
    const connection = new OfficeConnection({ ...handlers, onEnd: (reason) => ends.push(reason) }, () => new FakeSocket());
    connection.start();
    const first = FakeSocket.last!;
    first.onclose?.({ code: 4010 });
    expect(ends).toEqual(["full"]);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.last).toBe(first);
    connection.stop();
  });
});

describe("OfficeConnection: expulsa ou banida (#71)", () => {
  it("4011 encerra com kicked e 4012 com banned, sem religar", () => {
    for (const [code, reason] of [[4011, "kicked"], [4012, "banned"]] as const) {
      const ends: string[] = [];
      const connection = new OfficeConnection({ ...handlers, onEnd: (r) => ends.push(r) }, () => new FakeSocket());
      connection.start();
      const first = FakeSocket.last!;
      first.onclose?.({ code });
      expect(ends).toEqual([reason]);
      vi.advanceTimersByTime(60_000);
      expect(FakeSocket.last).toBe(first);
      connection.stop();
    }
  });
});

describe("OfficeConnection: o escritório é de outra versão (#126)", () => {
  it.each([PROTOCOL_VERSION - 1, PROTOCOL_VERSION + 1])("versão %i: não entra, diz que é de outra versão e não tenta de novo", (protocol) => {
    const seen: string[] = [];
    let opened = 0;
    const connection = new OfficeConnection({ onMessage: () => seen.push("mensagem"), onStatus: () => {}, onEnd: (reason) => seen.push(reason) }, () => {
      opened++;
      return new FakeSocket();
    });
    connection.start();
    FakeSocket.last!.onmessage!({ data: JSON.stringify({ type: "welcome", protocol, novidade: true }) });
    FakeSocket.last!.onclose!({ code: 1006 });
    vi.advanceTimersByTime(60_000);
    expect({ seen, opened }).toEqual({ seen: ["outdated"], opened: 1 });
  });
});

describe("OfficeConnection: o foco (#177)", () => {
  it("manda quanto falta na hora do envio, e não a hora do fim", () => {
    const connection = new OfficeConnection(handlers, () => new FakeSocket());
    connection.start();
    const until = Date.now() + 25 * 60_000;
    vi.advanceTimersByTime(60_000);
    connection.setStatus("busy", { until });
    connection.setStatus("busy", { until: null });
    connection.setStatus("busy", { until: Date.now() - 1 });
    // O relógio do computador foi atrasado em dois dias: o servidor recusaria mais de um dia de foco.
    connection.setStatus("busy", { until: Date.now() + 48 * 60 * 60_000 });
    connection.setStatus("available");
    expect(FakeSocket.last!.sent).toEqual([
      { type: "setStatus", status: "busy", focus: { leftMs: 24 * 60_000 } },
      { type: "setStatus", status: "busy", focus: { leftMs: null } },
      { type: "setStatus", status: "busy", focus: { leftMs: 1 } },
      { type: "setStatus", status: "busy", focus: { leftMs: 24 * 60 * 60_000 } },
      { type: "setStatus", status: "available" },
    ]);
    connection.stop();
  });
});
