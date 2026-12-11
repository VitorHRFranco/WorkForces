/**
 * O que o colega liberado digita no agente de outra pessoa (#73), a caminho do servidor. Junta as teclas de uma rajada,
 * corta em mensagens que cabem nos 4096 bytes do servidor e segura o ritmo abaixo dos 16 KB/s dele (uma colagem grande
 * chega inteira, só mais devagar). A fila tem limite: o que passa dele se perde.
 */

/** Unidades UTF-16 por mensagem: no pior caso (3 bytes por unidade, ou 4 por par) ficam até 4096 bytes. */
export const REMOTE_CHUNK = 1024;
/** Abaixo dos 16 KB/s do servidor, com folga. */
export const REMOTE_BYTES_PER_SECOND = 15 * 1024;
/** O máximo esperando para sair (unidades UTF-16). */
export const REMOTE_QUEUE_MAX = 64 * 1024;
/** Quanto esperar para juntar as teclas de uma rajada. */
export const REMOTE_COALESCE_MS = 40;
/** Conexão fechada ou cota local cheia: tenta de novo depois disto. */
const RETRY_MS = 250;

const encoder = new TextEncoder();
const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

/** Corta em `max` unidades sem partir um par substituto. */
function head(text: string, max: number): string {
  if (text.length <= max) return text;
  return isHighSurrogate(text.charCodeAt(max - 1)) ? text.slice(0, max - 1) : text.slice(0, max);
}

export class RemoteInput {
  private agentId: string | null = null;
  private pending = "";
  private armed = false;
  private windowStart = Number.NEGATIVE_INFINITY;
  private windowBytes = 0;

  constructor(
    private readonly send: (agentId: string, data: string) => boolean,
    private readonly schedule: (fn: () => void, ms: number) => void = (fn, ms) => void setTimeout(fn, ms),
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Digitação ou colagem para o agente; trocar de agente descarta o que ainda era do outro. */
  push(agentId: string, data: string): void {
    if (agentId !== this.agentId) {
      this.agentId = agentId;
      this.pending = "";
    }
    const room = REMOTE_QUEUE_MAX - this.pending.length;
    if (room <= 0 || data.length === 0) return;
    this.pending += head(data, room);
    this.arm(REMOTE_COALESCE_MS);
  }

  /** A permissão acabou ou o painel fechou: nada do que esperava sai. */
  clear(): void {
    this.agentId = null;
    this.pending = "";
  }

  private arm(ms: number): void {
    if (this.armed) return;
    this.armed = true;
    this.schedule(() => {
      this.armed = false;
      this.flush();
    }, ms);
  }

  private flush(): void {
    const now = this.now();
    if (now - this.windowStart >= 1_000) {
      this.windowStart = now;
      this.windowBytes = 0;
    }
    while (this.pending.length > 0 && this.agentId !== null) {
      const chunk = head(this.pending, REMOTE_CHUNK);
      const size = encoder.encode(chunk).length;
      if (this.windowBytes + size > REMOTE_BYTES_PER_SECOND) return this.arm(Math.max(1, this.windowStart + 1_000 - now));
      if (!this.send(this.agentId, chunk)) return this.arm(RETRY_MS);
      this.windowBytes += size;
      this.pending = this.pending.slice(chunk.length);
    }
  }
}
