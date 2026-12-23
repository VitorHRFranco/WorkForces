import { randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import type { MapVia } from "@workforces/protocol";
import type { MapResult, PortMapper } from "./wan.js";

// PCP (RFC 6887) e o NAT-PMP (RFC 6886), de onde ele veio: um pacote UDP pequeno ao roteador, na mesma porta.

const PORT = 5351;
/** Sem resposta, o pedido sai de novo com o dobro da espera, como pedem as RFCs; no fim, desiste (uns 2 s). */
const RETRIES_MS = [250, 500, 1_250];
/** Desfazer a porta não segura o desligar nem a saída do app por mais que isto. */
const STOP_MS = 3_000;
/** A concessão pedida ao roteador (s): se o app cair, a porta se fecha sozinha em até uma hora. */
const LEASE_S = 3_600;
/** Renova bem antes de a concessão vencer; se o roteador der menos tempo, na metade dele. */
const RENEW_MS = 30 * 60_000;
const MIN_RENEW_MS = 10_000;
const TCP = 6;

export type MapReply =
  | { status: "ok"; lease: number; externalPort: number; externalIp: string | null }
  | { status: "refused"; code: number }
  /** O roteador respondeu, mas não fala este protocolo. */
  | { status: "unsupported" };

interface Target {
  gateway: string;
  /** O IP deste computador na rede do roteador. */
  clientIp: string;
  port: number;
  /** Identifica a porta no PCP: a renovação e o desfazer levam o mesmo. */
  nonce: Buffer;
}

export interface PortProtocol {
  readonly via: MapVia;
  /** O pedido de abrir ou renovar a porta; com `lease` 0, de desfazer. */
  request(target: Target, lease: number): Buffer;
  /** null: não é a resposta deste pedido. */
  parse(reply: Buffer, target: Target): MapReply | null;
  /** O pedido do IP público e a leitura dele, quando não vem na resposta da porta. */
  address?: { request: Buffer; parse(reply: Buffer): { ip: string | null } | null };
}

const publicIp = (bytes: Buffer): string | null => (bytes.every((byte) => byte === 0) ? null : bytes.join("."));

export const natPmp: PortProtocol = {
  via: "nat-pmp",
  request({ port }, lease) {
    const packet = Buffer.alloc(12);
    packet[1] = 2; // abrir TCP
    packet.writeUInt16BE(port, 4);
    // Ao desfazer, a porta de fora vai zerada (RFC 6886, 3.4).
    packet.writeUInt16BE(lease === 0 ? 0 : port, 6);
    packet.writeUInt32BE(lease, 8);
    return packet;
  },
  parse(reply, { port }) {
    if (reply.length < 4 || (reply[1]! & 0x80) === 0) return null;
    // Um roteador só de PCP responde na versão dele.
    if (reply[0] !== 0) return { status: "unsupported" };
    const code = reply.readUInt16BE(2);
    if (code === 1 || code === 5) return { status: "unsupported" };
    if (reply[1] !== 130) return null;
    if (code !== 0) return { status: "refused", code };
    if (reply.length < 16 || reply.readUInt16BE(8) !== port) return null;
    return { status: "ok", externalPort: reply.readUInt16BE(10), lease: reply.readUInt32BE(12), externalIp: null };
  },
  address: {
    request: Buffer.from([0, 0]),
    parse(reply) {
      if (reply.length < 4 || reply[0] !== 0 || reply[1] !== 128) return null;
      return { ip: reply.readUInt16BE(2) === 0 && reply.length >= 12 ? publicIp(reply.subarray(8, 12)) : null };
    },
  },
};

/** ::ffff:0:0/96, onde o PCP põe um IPv4. */
const V4_PREFIX = Buffer.from("00000000000000000000ffff", "hex");

export const pcp: PortProtocol = {
  via: "pcp",
  request({ clientIp, port, nonce }, lease) {
    const packet = Buffer.alloc(60);
    packet[0] = 2;
    packet[1] = 1; // MAP
    packet.writeUInt32BE(lease, 4);
    V4_PREFIX.copy(packet, 8);
    Buffer.from(clientIp.split(".").map(Number)).copy(packet, 20);
    nonce.copy(packet, 24);
    packet[36] = TCP;
    packet.writeUInt16BE(port, 40);
    // Ao desfazer, a porta e o endereço de fora vão zerados (RFC 6887, 15.1).
    if (lease > 0) {
      packet.writeUInt16BE(port, 42);
      V4_PREFIX.copy(packet, 44);
    }
    return packet;
  },
  parse(reply, { port, nonce }) {
    if (reply.length < 4 || (reply[1]! & 0x80) === 0) return null;
    // Um roteador só de NAT-PMP responde na versão dele (RFC 6887, 9).
    if (reply[0] !== 2) return { status: "unsupported" };
    const code = reply[3]!;
    if (code === 1 || code === 4) return { status: "unsupported" };
    const ours = reply.length >= 60 && reply[1] === 0x81 && reply.subarray(24, 36).equals(nonce) && reply[36] === TCP && reply.readUInt16BE(40) === port;
    if (!ours) return null;
    if (code !== 0) return { status: "refused", code };
    const external = reply.subarray(44, 60);
    return {
      status: "ok",
      lease: reply.readUInt32BE(4),
      externalPort: reply.readUInt16BE(42),
      externalIp: external.subarray(0, 12).equals(V4_PREFIX) ? publicIp(external.subarray(12)) : null,
    };
  },
};

/**
 * Manda o pacote ao roteador e repete até vir uma resposta que `parse` reconheça. O socket é ligado ao roteador: o sistema
 * descarta o que vier de outro endereço. Nunca rejeita: sem resposta, sem rede ou com o sinal abortado, null.
 */
function ask<T>(target: Target, routerPort: number, packet: Buffer, parse: (reply: Buffer) => T | null, signal?: AbortSignal): Promise<T | null> {
  return new Promise((resolve) => {
    const socket = createSocket("udp4");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: T | null): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      socket.removeAllListeners("message");
      try {
        socket.close();
      } catch {
        // já fechado
      }
      resolve(value);
    };
    const onAbort = (): void => finish(null);
    if (signal?.aborted) return finish(null);
    signal?.addEventListener("abort", onAbort, { once: true });
    // O roteador que recusa a porta 5351 aparece aqui como erro: não espera o prazo.
    socket.on("error", () => finish(null));
    socket.on("message", (reply) => {
      const value = parse(reply);
      if (value !== null) finish(value);
    });
    const send = (attempt: number): void => {
      const wait = RETRIES_MS[attempt];
      if (wait === undefined) return finish(null);
      socket.send(packet);
      timer = setTimeout(() => send(attempt + 1), wait);
    };
    socket.bind({ address: target.clientIp, port: 0 }, () => socket.connect(routerPort, target.gateway, () => send(0)));
  });
}

interface OpenPort {
  target: Target;
  timer: ReturnType<typeof setTimeout> | null;
  /** A renovação que já saiu e ainda não teve resposta (nunca rejeita). */
  renewing: Promise<void> | null;
  closed: boolean;
}

/** Abre a porta por PCP ou NAT-PMP, renova enquanto o app roda e a desfaz ao desligar. */
export function udpPortMapper(
  protocol: PortProtocol,
  deps: {
    gateway(): Promise<string | null>;
    localAddress(gateway: string): string | null;
    log?(m: string): void;
    /** Só os testes: a porta do roteador de mentira. */
    routerPort?: number;
  },
): PortMapper {
  const routerPort = deps.routerPort ?? PORT;
  const log = (m: string): void => deps.log?.(`${protocol.via}: ${m}`);
  let current: OpenPort | null = null;

  const map = (target: Target, lease: number, signal?: AbortSignal): Promise<MapReply | null> =>
    ask(target, routerPort, protocol.request(target, lease), (reply) => protocol.parse(reply, target), signal);

  /** O roteador deu outra porta de fora: não serve, porque o convite leva a do escritório. */
  const giveBack = async (target: Target): Promise<void> => {
    log(`o roteador ofereceu outra porta no lugar da ${target.port}`);
    await map(target, 0);
  };

  const schedule = (open: OpenPort, lease: number): void => {
    if (open.closed) return;
    open.timer = setTimeout(
      () => {
        open.renewing = renew(open).finally(() => (open.renewing = null));
      },
      Math.max(MIN_RENEW_MS, Math.min(RENEW_MS, (lease * 1000) / 2)),
    );
    // A renovação não segura o app aberto.
    open.timer.unref();
  };

  /** Um roteador que reiniciou perdeu a porta: a renovação é igual ao primeiro pedido e a abre de novo. */
  const renew = async (open: OpenPort): Promise<void> => {
    const reply = await map(open.target, LEASE_S);
    if (reply?.status !== "ok") {
      log(`não consegui renovar a porta ${open.target.port} (${reply?.status === "refused" ? `código ${reply.code}` : "sem resposta"})`);
      return schedule(open, LEASE_S / 12);
    }
    if (reply.externalPort !== open.target.port) await giveBack(open.target);
    schedule(open, reply.lease);
  };

  async function close(): Promise<void> {
    const open = current;
    current = null;
    if (!open) return;
    open.closed = true;
    if (open.timer) clearTimeout(open.timer);
    // Um prazo só para tudo: esperar a renovação que já saiu (senão ela reabriria a porta) e desfazer.
    const budget = AbortSignal.timeout(STOP_MS);
    const expired = new Promise<void>((resolve) => budget.addEventListener("abort", () => resolve(), { once: true }));
    await Promise.race([open.renewing, expired]);
    const reply = budget.aborted ? null : await map(open.target, 0, budget);
    if (reply?.status !== "ok") log(`não consegui desfazer a porta ${open.target.port} (${reply?.status === "refused" ? `código ${reply.code}` : "sem resposta"})`);
  }

  async function open(port: number): Promise<MapResult> {
    await close();
    const gateway = await deps.gateway();
    const clientIp = gateway === null ? null : deps.localAddress(gateway);
    if (gateway === null || clientIp === null) return { ok: false, reason: "no-gateway" };
    const target: Target = { gateway, clientIp, port, nonce: randomBytes(12) };
    const reply = await map(target, LEASE_S);
    if (reply === null || reply.status === "unsupported") return { ok: false, reason: "no-gateway" };
    if (reply.status === "refused") {
      log(`o roteador não abriu a porta ${port} (código ${reply.code})`);
      return { ok: false, reason: "refused" };
    }
    if (reply.externalPort !== port) {
      await giveBack(target);
      return { ok: false, reason: "port-taken" };
    }
    const opened: OpenPort = { target, timer: null, renewing: null, closed: false };
    current = opened;
    schedule(opened, reply.lease);
    const address = protocol.address;
    const externalIp = address ? ((await ask(target, routerPort, address.request, address.parse))?.ip ?? null) : reply.externalIp;
    return { ok: true, via: protocol.via, externalIp };
  }

  return { open, close };
}
