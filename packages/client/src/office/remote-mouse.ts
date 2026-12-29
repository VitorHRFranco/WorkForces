import { type TerminalMouse, WHEEL_MAX_LINES } from "@workforces/protocol";

/** O menor intervalo entre duas mensagens da roda: com a digitação junto, cabe no que o servidor aceita por segundo. */
export const REMOTE_MOUSE_MS = 50;

type Wheel = Extract<TerminalMouse, { kind: "wheel" }>;

/**
 * O colega liberado rola e clica no agente de outra pessoa (#170), a caminho do servidor. A primeira volta da roda sai na
 * hora; as de uma rajada se somam. O que não sai (conexão fechada, cota cheia) se perde: rolar atrasado só confundiria.
 */
export class RemoteMouse {
  private agentId: string | null = null;
  private pending: Wheel | null = null;
  private armed = false;
  private lastSentAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly send: (agentId: string, mouse: TerminalMouse) => void,
    private readonly schedule: (fn: () => void, ms: number) => void = (fn, ms) => void setTimeout(fn, ms),
    private readonly now: () => number = () => performance.now(),
  ) {}

  push(agentId: string, mouse: TerminalMouse): void {
    if (agentId !== this.agentId) {
      this.agentId = agentId;
      this.pending = null;
    }
    if (mouse.kind !== "wheel") {
      // O clique vale na tela já rolada; voltar ao fim dispensa a rolagem que esperava.
      if (mouse.kind === "click") this.flush();
      this.pending = null;
      this.send(agentId, mouse);
      return;
    }
    const lines = Math.max(-WHEEL_MAX_LINES, Math.min(WHEEL_MAX_LINES, (this.pending?.lines ?? 0) + mouse.lines));
    this.pending = { ...mouse, lines };
    if (this.armed) return;
    const wait = this.lastSentAt + REMOTE_MOUSE_MS - this.now();
    if (wait <= 0) return this.flush();
    this.armed = true;
    this.schedule(() => {
      this.armed = false;
      this.flush();
    }, wait);
  }

  /** A permissão acabou ou o painel fechou: nada do que esperava sai. */
  clear(): void {
    this.agentId = null;
    this.pending = null;
  }

  private flush(): void {
    const wheel = this.pending;
    this.pending = null;
    if (wheel === null || wheel.lines === 0 || this.agentId === null) return;
    this.lastSentAt = this.now();
    this.send(this.agentId, wheel);
  }
}
