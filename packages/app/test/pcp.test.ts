import { createSocket, type Socket } from "node:dgram";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { natPmp, pcp, udpPortMapper, type PortProtocol } from "../src/host/pcp.js";
import type { PortMapper } from "../src/host/wan.js";

const V4 = "00000000000000000000ffff";
const IP = "cb007107"; // 203.0.113.7

const sockets: Socket[] = [];
const mappers: PortMapper[] = [];
afterEach(async () => {
  await Promise.all(mappers.splice(0).map((mapper) => mapper.close()));
  for (const socket of sockets.splice(0)) socket.close();
  vi.useRealTimers();
});

/** Um roteador de mentira em 127.0.0.1: `answer` recebe cada pedido e devolve as respostas dele. */
async function router(answer: (packet: Buffer, count: number) => Buffer[]): Promise<{ port: number; packets: Buffer[] }> {
  const packets: Buffer[] = [];
  const socket = createSocket("udp4");
  sockets.push(socket);
  socket.on("message", (packet, from) => {
    packets.push(packet);
    for (const reply of answer(packet, packets.length)) socket.send(reply, from.port, from.address);
  });
  await new Promise<void>((resolve) => socket.bind({ address: "127.0.0.1", port: 0 }, resolve));
  return { port: (socket.address() as AddressInfo).port, packets };
}

/** O roteador que fala direito os dois protocolos, com a porta de fora e a concessão que o teste escolher. */
function good(options: { external?: number; lease?: number; code?: number } = {}): (packet: Buffer) => Buffer[] {
  return (packet) => {
    const code = options.code ?? 0;
    if (packet[0] === 0 && packet[1] === 0) return [Buffer.from(`0080000000000001${IP}`, "hex")];
    if (packet[0] === 0) {
      const lease = packet.readUInt32BE(8);
      const reply = Buffer.alloc(16);
      reply[1] = 130;
      reply.writeUInt16BE(code, 2);
      packet.copy(reply, 8, 4, 6);
      reply.writeUInt16BE(lease === 0 ? 0 : (options.external ?? packet.readUInt16BE(6)), 10);
      reply.writeUInt32BE(lease === 0 ? 0 : (options.lease ?? lease), 12);
      return [reply];
    }
    const lease = packet.readUInt32BE(4);
    const reply = Buffer.from(packet);
    reply[1] = 0x81;
    reply[3] = code;
    reply.writeUInt32BE(lease === 0 ? 0 : (options.lease ?? lease), 4);
    reply.fill(0, 8, 24);
    if (lease > 0) {
      reply.writeUInt16BE(options.external ?? packet.readUInt16BE(42), 42);
      Buffer.from(V4 + IP, "hex").copy(reply, 44);
    }
    return [reply];
  };
}

function mapperFor(protocol: PortProtocol, routerPort: number, log: string[] = []): PortMapper {
  const mapper = udpPortMapper(protocol, { gateway: async () => "127.0.0.1", localAddress: () => "127.0.0.1", routerPort, log: (m) => log.push(m) });
  mappers.push(mapper);
  return mapper;
}

/** Espera a rede de verdade com o relógio parado: a resposta chega sem nenhum prazo andar. */
async function networkUntil(done: () => boolean): Promise<void> {
  for (const end = performance.now() + 5_000; !done(); ) {
    if (performance.now() > end) throw new Error("o pacote não chegou");
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** A concessão de um pedido de porta. */
const leaseOf = (packet: Buffer): number => packet.readUInt32BE(packet[0] === 0 ? 8 : 4);

describe("os pacotes, byte a byte", () => {
  const target = { gateway: "192.168.0.1", clientIp: "192.168.0.10", port: 4600, nonce: Buffer.from("0102030405060708090a0b0c", "hex") };

  it("NAT-PMP (RFC 6886, 3.3 e 3.4): ao desfazer, a porta de fora vai zerada", () => {
    expect(natPmp.request(target, 3600).toString("hex")).toBe("00020000" + "11f8" + "11f8" + "00000e10");
    expect(natPmp.request(target, 0).toString("hex")).toBe("00020000" + "11f8" + "0000" + "00000000");
  });

  it("PCP (RFC 6887, 7.1, 11.1 e 15.1): ao desfazer, a porta e o endereço de fora vão zerados", () => {
    const head = (lease: string) => `02010000${lease}${V4}c0a8000a` + "0102030405060708090a0b0c" + "06000000";
    expect(pcp.request(target, 3600).toString("hex")).toBe(head("00000e10") + "11f8" + "11f8" + V4 + "00000000");
    expect(pcp.request(target, 0).toString("hex")).toBe(head("00000000") + "11f8" + "0000" + "0".repeat(32));
  });
});

describe.each([
  ["PCP", pcp],
  ["NAT-PMP", natPmp],
] as const)("abrir a porta por %s (#51)", (_name, protocol) => {
  it("abre com o IP público e, ao desligar, desfaz", async () => {
    const { port, packets } = await router(good());
    const mapper = mapperFor(protocol, port);
    expect(await mapper.open(4600)).toEqual({ ok: true, via: protocol.via, externalIp: "203.0.113.7" });
    expect(leaseOf(packets[0]!)).toBe(3600);
    await mapper.close();
    expect(leaseOf(packets.at(-1)!)).toBe(0);
    const before = packets.length;
    await mapper.close();
    expect(packets).toHaveLength(before);
  });

  it("um pacote perdido sai de novo; sem resposta nenhuma, desiste em uns 2 s", async () => {
    const { port, packets } = await router((packet, count) => (count === 1 ? [] : good()(packet)));
    expect(await mapperFor(protocol, port).open(4600)).toMatchObject({ ok: true });
    expect(packets[1]).toEqual(packets[0]);

    const mute = await router(() => []);
    const start = Date.now();
    expect(await mapperFor(protocol, mute.port).open(4600)).toEqual({ ok: false, reason: "no-gateway" });
    expect(mute.packets).toHaveLength(3);
    expect(Date.now() - start).toBeLessThan(3_000);
  });

  it("o roteador recusa, ou dá outra porta de fora (que é devolvida)", async () => {
    const log: string[] = [];
    const refusing = await router(good({ code: 2 }));
    expect(await mapperFor(protocol, refusing.port, log).open(4600)).toEqual({ ok: false, reason: "refused" });
    expect(log.join()).toContain("código 2");

    const other = await router(good({ external: 50_000 }));
    expect(await mapperFor(protocol, other.port).open(4600)).toEqual({ ok: false, reason: "port-taken" });
    expect(other.packets.map(leaseOf)).toEqual([3600, 0]);
  });

  it("um roteador que só fala o outro protocolo é reconhecido na hora, sem esperar o prazo", async () => {
    // Responde na versão dele, com o código 1 (versão não suportada).
    const reply = protocol === pcp ? Buffer.from("0080000100000000", "hex") : Buffer.from(`0280000100000000${"0".repeat(32)}`, "hex");
    const { port, packets } = await router(() => [reply]);
    expect(await mapperFor(protocol, port).open(4600)).toEqual({ ok: false, reason: "no-gateway" });
    expect(packets).toHaveLength(1);
  });

  it("ignora resposta curta, lixo e a de outro pedido, e aceita a certa", async () => {
    const { port } = await router((packet) => {
      const right = good()(packet);
      if (packet.length === 2) return right;
      const wrong = Buffer.from(right[0]!);
      wrong[protocol === pcp ? 24 : 8]! ^= 0xff; // outro nonce (PCP) ou outra porta (NAT-PMP)
      return [Buffer.alloc(0), Buffer.from("abc"), packet, right[0]!.subarray(0, 10), wrong, ...right];
    });
    expect(await mapperFor(protocol, port).open(4600)).toEqual({ ok: true, via: protocol.via, externalIp: "203.0.113.7" });
  });

  it("renova na metade da concessão que o roteador deu, e tenta de novo mais tarde se ele não responder", async () => {
    let silent = false;
    let answered = 0;
    const { port, packets } = await router((packet) => {
      if (silent) return [];
      answered++;
      return good({ lease: 600 })(packet);
    });
    const log: string[] = [];
    const mapper = mapperFor(protocol, port, log);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await mapper.open(4600);
    const opened = packets.length;
    await vi.advanceTimersByTimeAsync(299_999);
    expect(packets).toHaveLength(opened);
    await vi.advanceTimersByTimeAsync(1);
    await networkUntil(() => packets.length === opened + 1 && vi.getTimerCount() === 1);
    expect(leaseOf(packets.at(-1)!)).toBe(3600);

    // O roteador some: três tentativas, e a renovação seguinte vem antes de a concessão vencer.
    silent = true;
    await vi.advanceTimersByTimeAsync(300_000);
    await networkUntil(() => packets.length === opened + 2);
    await vi.advanceTimersByTimeAsync(2_000);
    await networkUntil(() => log.some((line) => line.includes("não consegui renovar")));
    silent = false;
    const before = answered;
    await vi.advanceTimersByTimeAsync(150_000);
    await networkUntil(() => answered === before + 1);
    vi.useRealTimers();
  });
});

it("sem rota padrão, ou com o roteador fora das redes deste computador, nem pergunta", async () => {
  const none = udpPortMapper(pcp, { gateway: async () => null, localAddress: () => "127.0.0.1" });
  const outside = udpPortMapper(pcp, { gateway: async () => "10.0.0.1", localAddress: () => null });
  for (const mapper of [none, outside]) expect(await mapper.open(4600)).toEqual({ ok: false, reason: "no-gateway" });
});
