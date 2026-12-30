import type { AgentHello, FrameBody, ServerToClient } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { Hub, SLOW_CLIENT_BYTES, SLOW_VIEWER_BYTES, type BridgeLink, type ClientLink } from "../src/realtime/hub.js";

const AGENT = "0b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4b";
const ana = { id: 1, name: "ana" };
const bia = { id: 2, name: "bia" };

class FakeBridge implements BridgeLink {
  readonly viewers: number[] = [];
  readonly closed: [number, string][] = [];
  constructor(readonly tokenId = 1) {}
  sendViewers(n: number): void {
    this.viewers.push(n);
  }
  sendRemoteInput(): void {}
  sendRemoteMouse(): void {}
  sendShareRevoked(): void {}
  close(code: number, reason: string): void {
    this.closed.push([code, reason]);
  }
}

class FakeClient implements ClientLink {
  readonly messages: ServerToClient[] = [];
  buffered = 0;
  readonly closed: [number, string][] = [];
  constructor(readonly userId = 1) {}
  close(code: number, reason: string): void {
    this.closed.push([code, reason]);
  }
  send(message: ServerToClient): void {
    this.messages.push(message);
  }
  bufferedAmount(): number {
    return this.buffered;
  }
  frames() {
    return this.messages.filter((m): m is Extract<ServerToClient, { type: "frame" }> => m.type === "frame");
  }
  types() {
    return this.messages.map((m) => m.type);
  }
}

const hello = (label = "loja"): AgentHello => ({ type: "hello", protocol: 2, kind: "agent", agentId: AGENT, label, cols: 10, rows: 2 });
const frame = (seq: number, key: boolean, lines: [number, string][]): FrameBody => ({
  seq,
  key,
  cols: 10,
  rows: 2,
  cursor: { x: 0, y: 0, visible: true },
  lines,
});

describe("Hub", () => {
  it("anuncia agentes e recusa agentId de outro dono", () => {
    const hub = new Hub();
    const client = new FakeClient();
    hub.addClient(client);
    expect(hub.registerAgent(ana, hello(), new FakeBridge())).toEqual({ ok: true });
    expect(client.messages).toEqual([
      { type: "agentAdded", agent: { id: AGENT, ownerId: 1, ownerName: "ana", label: "loja", status: "idle", connected: true, ownerAway: false } },
    ]);
    expect(hub.registerAgent(bia, hello(), new FakeBridge(2))).toEqual({ ok: false, reason: "agent-id-taken" });
    expect(hub.addClient(new FakeClient(3))).toHaveLength(1);
  });

  it("diz aos navegadores qual IA é, e segue a da última conexão; sem o campo, não inventa (#9)", () => {
    const hub = new Hub();
    const client = new FakeClient();
    hub.addClient(client);
    hub.registerAgent(ana, { ...hello(), ai: "codex" }, new FakeBridge());
    expect(client.messages.at(-1)).toMatchObject({ type: "agentAdded", agent: { ai: "codex" } });
    hub.registerAgent(ana, { ...hello(), ai: "gemini" }, new FakeBridge());
    expect(client.messages.at(-1)).toMatchObject({ type: "agentUpdated", agent: { ai: "gemini" } });
    hub.registerAgent(ana, hello(), new FakeBridge());
    const last = client.messages.at(-1) as Extract<ServerToClient, { type: "agentUpdated" }>;
    expect(last.agent).not.toHaveProperty("ai");
  });

  it("agente de quem não está com o escritório aberto aparece como dono fora", () => {
    const hub = new Hub();
    const watcher = new FakeClient(bia.id);
    hub.addClient(watcher);
    hub.registerAgent(ana, hello(), new FakeBridge());
    expect(watcher.messages.at(-1)).toMatchObject({ type: "agentAdded", agent: { ownerAway: true } });
    const firstTab = new FakeClient(ana.id);
    hub.addClient(firstTab);
    expect(watcher.messages.at(-1)).toMatchObject({ type: "agentUpdated", agent: { ownerAway: false } });
    // Segunda aba entra antes de a primeira sair: não pisca "dono fora".
    const secondTab = new FakeClient(ana.id);
    hub.addClient(secondTab);
    hub.removeClient(firstTab);
    expect(watcher.messages.filter((m) => m.type === "agentUpdated")).toHaveLength(1);
    hub.removeClient(secondTab);
    expect(watcher.messages.at(-1)).toMatchObject({ type: "agentUpdated", agent: { ownerAway: true } });
    hub.removeClient(secondTab);
    expect(watcher.messages.filter((m) => m.type === "agentUpdated")).toHaveLength(2);
  });

  it("nova conexão do mesmo dono substitui a antiga", () => {
    const hub = new Hub();
    const old = new FakeBridge();
    hub.registerAgent(ana, hello(), old);
    const fresh = new FakeBridge();
    hub.registerAgent(ana, hello("loja-2"), fresh);
    expect(old.closed).toHaveLength(1);
    expect(hub.addClient(new FakeClient())[0]?.label).toBe("loja-2");
    hub.agentStatus(old, AGENT, "working");
    expect(hub.addClient(new FakeClient())[0]?.status).toBe("idle");
  });

  it("primeiro visitante pede quadros; o segundo recebe a tela guardada na hora", () => {
    const hub = new Hub();
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    hub.agentFrame(bridge, AGENT, frame(1, true, [[0, "ignorado"], [1, ""]]));
    const first = new FakeClient();
    hub.addClient(first);
    expect(hub.watch(first, AGENT)).toBe("ok");
    expect(bridge.viewers).toEqual([1]);
    expect(first.frames()).toEqual([]);
    hub.agentFrame(bridge, AGENT, frame(5, false, [[0, "diff antes do chave"]]));
    expect(first.frames()).toEqual([]);
    hub.agentFrame(bridge, AGENT, frame(6, true, [[0, "OLÁ"], [1, ""]]));
    hub.agentFrame(bridge, AGENT, frame(7, false, [[1, "linha 2"]]));
    expect(first.frames().map((f) => f.seq)).toEqual([6, 7]);
    const second = new FakeClient(2);
    hub.addClient(second);
    hub.watch(second, AGENT);
    expect(bridge.viewers).toEqual([1, 2]);
    expect(second.frames()).toEqual([
      { type: "frame", agentId: AGENT, seq: 7, key: true, cols: 10, rows: 2, cursor: { x: 0, y: 0, visible: true }, lines: [[0, "OLÁ"], [1, "linha 2"]] },
    ]);
  });

  it("sem visitantes a tela guardada é descartada", () => {
    const hub = new Hub();
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const client = new FakeClient();
    hub.addClient(client);
    hub.watch(client, AGENT);
    hub.agentFrame(bridge, AGENT, frame(1, true, [[0, "segredo de antes"], [1, ""]]));
    hub.unwatch(client);
    expect(bridge.viewers).toEqual([1, 0]);
    const later = new FakeClient(2);
    hub.addClient(later);
    hub.watch(later, AGENT);
    expect(later.frames()).toEqual([]);
  });

  it("visitante lento pula diffs e recebe quadro-chave quando a fila esvazia", () => {
    const hub = new Hub();
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const slow = new FakeClient();
    hub.addClient(slow);
    hub.watch(slow, AGENT);
    hub.agentFrame(bridge, AGENT, frame(1, true, [[0, "a"], [1, ""]]));
    slow.buffered = SLOW_VIEWER_BYTES + 1;
    hub.agentFrame(bridge, AGENT, frame(2, false, [[0, "b"]]));
    hub.agentFrame(bridge, AGENT, frame(3, false, [[0, "c"]]));
    expect(slow.frames().map((f) => f.seq)).toEqual([1]);
    slow.buffered = 0;
    hub.agentFrame(bridge, AGENT, frame(4, false, [[1, "d"]]));
    expect(slow.frames().at(-1)).toMatchObject({ seq: 4, key: true, lines: [[0, "c"], [1, "d"]] });
  });

  it("a própria tela inteira na fila não faz pular o quadro seguinte; só o que passa dela (#94)", () => {
    const hub = new Hub();
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    /** Uma conexão que não esvazia sozinha: cada mensagem fica na fila. */
    class SlowLink extends FakeClient {
      override send(message: ServerToClient): void {
        super.send(message);
        this.buffered += JSON.stringify(message).length;
      }
    }
    const link = new SlowLink();
    hub.addClient(link);
    hub.watch(link, AGENT);
    hub.agentFrame(bridge, AGENT, frame(1, true, [[0, "x".repeat(2 * SLOW_VIEWER_BYTES)], [1, ""]]));
    hub.agentFrame(bridge, AGENT, frame(2, false, [[1, "a"]]));
    expect(link.frames().map((f) => [f.seq, f.key])).toEqual([[1, true], [2, false]]);
    hub.agentFrame(bridge, AGENT, frame(3, false, [[1, "y".repeat(SLOW_VIEWER_BYTES)]]));
    hub.agentFrame(bridge, AGENT, frame(4, false, [[1, "pulado"]]));
    expect(link.frames().map((f) => f.seq)).toEqual([1, 2, 3]);
    link.buffered = 0;
    hub.agentFrame(bridge, AGENT, frame(5, false, [[1, "fim"]]));
    expect(link.frames().at(-1)).toMatchObject({ seq: 5, key: true });
    expect(link.frames().at(-1)!.lines[1]).toEqual([1, "fim"]);
    hub.unwatch(link);
  });

  it("quando a ponte cai, o agente fica 'reconectando' e some depois do prazo", async () => {
    const hub = new Hub(20);
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const client = new FakeClient();
    hub.addClient(client);
    hub.watch(client, AGENT);
    hub.agentDisconnected(bridge, AGENT);
    expect(client.messages.at(-1)).toMatchObject({ type: "agentUpdated", agent: { connected: false } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(client.types().slice(-2)).toEqual(["watchEnded", "agentRemoved"]);
    expect(hub.addClient(new FakeClient(2))).toEqual([]);
  });

  it("agentEnded remove o agente na hora, mas só para a ponte atual", () => {
    const hub = new Hub(60_000);
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const client = new FakeClient();
    hub.addClient(client);
    hub.watch(client, AGENT);
    hub.agentEnded(bridge, AGENT);
    expect(client.types().slice(-2)).toEqual(["watchEnded", "agentRemoved"]);
    expect(hub.addClient(new FakeClient(2))).toEqual([]);

    const old = new FakeBridge();
    hub.registerAgent(ana, hello(), old);
    const fresh = new FakeBridge();
    hub.registerAgent(ana, hello(), fresh);
    hub.agentEnded(old, AGENT);
    expect(hub.addClient(new FakeClient(3))).toHaveLength(1);
  });

  it("reconectar dentro do prazo mantém o agente e pede quadros de novo", async () => {
    const hub = new Hub(30);
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const client = new FakeClient();
    hub.addClient(client);
    hub.watch(client, AGENT);
    hub.agentDisconnected(bridge, AGENT);
    const again = new FakeBridge();
    hub.registerAgent(ana, hello(), again);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(again.viewers).toEqual([1]);
    expect(client.types()).not.toContain("agentRemoved");
  });

  it("revogar um token fecha só as pontes dele", () => {
    const hub = new Hub();
    const mine = new FakeBridge(7);
    const other = new FakeBridge(8);
    hub.registerAgent(ana, hello(), mine);
    hub.registerAgent(ana, { ...hello(), agentId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f" }, other);
    const watcher = new FakeClient();
    hub.addClient(watcher);
    hub.watch(watcher, AGENT);
    hub.closeBridgesForToken(7);
    expect(mine.closed).toEqual([[4001, "token revoked"]]);
    expect(other.closed).toEqual([]);
    expect(watcher.messages.at(-1)).toMatchObject({ type: "agentUpdated", agent: { connected: false } });
  });

  it("watch de agente que não existe cancela o anterior", () => {
    const hub = new Hub();
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const client = new FakeClient();
    hub.addClient(client);
    hub.watch(client, AGENT);
    expect(hub.watch(client, "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f")).toBe("gone");
    expect(bridge.viewers).toEqual([1, 0]);
  });

  it("visitante lento recebe a tela quando a fila esvazia, mesmo sem novos quadros", async () => {
    const hub = new Hub(30_000, 20);
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const slow = new FakeClient();
    hub.addClient(slow);
    hub.watch(slow, AGENT);
    hub.agentFrame(bridge, AGENT, frame(1, true, [[0, "a"], [1, ""]]));
    slow.buffered = SLOW_VIEWER_BYTES + 1;
    hub.agentFrame(bridge, AGENT, frame(2, false, [[0, "b"]]));
    slow.buffered = 0;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(slow.frames().at(-1)).toMatchObject({ seq: 2, key: true, lines: [[0, "b"], [1, ""]] });
  });

  it("watch repetido não empilha a tela para quem não está lendo", async () => {
    const hub = new Hub(30_000, 20);
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const slow = new FakeClient();
    hub.addClient(slow);
    hub.watch(slow, AGENT);
    hub.agentFrame(bridge, AGENT, frame(1, true, [[0, "a"], [1, ""]]));
    slow.buffered = SLOW_VIEWER_BYTES + 1;
    for (let i = 0; i < 20; i++) hub.watch(slow, AGENT);
    expect(slow.frames()).toHaveLength(1);
    slow.buffered = 0;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(slow.frames()).toHaveLength(2);
    expect(slow.frames().at(-1)).toMatchObject({ seq: 1, key: true });
  });

  it("só assiste quem pode, e quem sai da zona deixa de assistir", () => {
    let allowed = false;
    const hub = new Hub(30_000, 200, () => allowed);
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const visitor = new FakeClient(bia.id);
    hub.addClient(visitor);
    expect(hub.watch(visitor, AGENT)).toBe("denied");
    expect(bridge.viewers).toEqual([]);
    allowed = true;
    expect(hub.watch(visitor, AGENT)).toBe("ok");
    hub.recheckWatch(visitor);
    expect(bridge.viewers).toEqual([1]);
    allowed = false;
    hub.recheckWatch(visitor);
    expect(bridge.viewers).toEqual([1, 0]);
    expect(visitor.messages.at(-1)).toEqual({ type: "watchEnded", agentId: AGENT, reason: "left-zone" });
    hub.recheckWatch(visitor);
    expect(visitor.messages.filter((m) => m.type === "watchEnded")).toHaveLength(1);
  });

  it("o dono trocou de mesa: quem assiste e ficou fora da zona nova sai com left-zone (#63)", () => {
    let allowed = true;
    const hub = new Hub(30_000, 200, () => allowed);
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const visitor = new FakeClient(bia.id);
    hub.addClient(visitor);
    expect(hub.watch(visitor, AGENT)).toBe("ok");
    hub.recheckOwner(ana.id);
    expect(visitor.messages.filter((m) => m.type === "watchEnded")).toHaveLength(0);
    allowed = false;
    hub.recheckOwner(bia.id);
    expect(visitor.messages.filter((m) => m.type === "watchEnded")).toHaveLength(0);
    hub.recheckOwner(ana.id);
    expect(visitor.messages.at(-1)).toEqual({ type: "watchEnded", agentId: AGENT, reason: "left-zone" });
    expect(bridge.viewers.at(-1)).toBe(0);
  });
});

describe("Hub: mesa fechada", () => {
  it("quem assiste sai com desk-closed, a ponte recebe viewers 0 e ninguém volta a assistir, nem a dona", () => {
    let closed = false;
    const hub = new Hub(30_000, 200, () => true, () => closed);
    const bridge = new FakeBridge();
    hub.registerAgent(ana, hello(), bridge);
    const visitor = new FakeClient(bia.id);
    const owner = new FakeClient(ana.id);
    hub.addClient(visitor);
    hub.addClient(owner);
    expect(hub.watch(visitor, AGENT)).toBe("ok");
    hub.agentFrame(bridge, AGENT, frame(1, true, [[0, "oi"]]));
    closed = true;
    hub.closeDesk(bia.id); // a mesa de outra pessoa não muda nada
    expect(bridge.viewers).toEqual([1]);
    hub.closeDesk(ana.id);
    expect(bridge.viewers).toEqual([1, 0]);
    expect(visitor.messages.at(-1)).toEqual({ type: "watchEnded", agentId: AGENT, reason: "desk-closed" });
    expect(hub.watch(visitor, AGENT)).toBe("closed");
    expect(hub.watch(owner, AGENT)).toBe("closed");
    hub.agentFrame(bridge, AGENT, frame(2, false, [[0, "segredo"]]));
    expect(visitor.frames().map((f) => f.seq)).toEqual([1]);
    expect(bridge.viewers).toEqual([1, 0]);
  });
});

describe("Hub: navegador lento", () => {
  it("navegador que não lê é desconectado nos avisos gerais", () => {
    const hub = new Hub();
    const slow = new FakeClient(1);
    const normal = new FakeClient(2);
    hub.addClient(slow);
    hub.addClient(normal);
    slow.buffered = SLOW_CLIENT_BYTES + 1;
    hub.broadcast({ type: "playerLeft", playerId: 9 });
    expect(slow.closed).toEqual([[4008, "connection too slow"]]);
    expect(slow.messages).toEqual([]);
    expect(normal.messages).toEqual([{ type: "playerLeft", playerId: 9 }]);
  });
});
