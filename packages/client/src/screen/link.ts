import { encodeScreen, parseScreen, type AppBridge, type ScreenPacket } from "@workforces/protocol";

const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 15_000;

let nextId = 1;

/** A conexão da tela (#118): mora no processo principal, e religa sozinha enquanto há o que ver. */
export class ScreenLink {
  private id: number | null = null;
  private open = false;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private waiting: ((open: boolean) => void)[] = [];
  private readonly unsubscribe: () => void;

  constructor(
    private readonly screen: Pick<AppBridge["screen"], "open" | "send" | "close" | "onEvent">,
    private readonly handlers: { onPacket(packet: ScreenPacket): void; onBehind(): void },
  ) {
    this.unsubscribe = screen.onEvent((id, event) => {
      if (id !== this.id) return;
      if (event.type === "open") {
        this.open = true;
        this.attempt = 0;
        this.settle(true);
      } else if (event.type === "packet") {
        const packet = parseScreen(event.data);
        if (packet) this.handlers.onPacket(packet);
      } else if (event.type === "behind") this.handlers.onBehind();
      else {
        this.id = null;
        this.open = false;
        this.settle(false);
        this.timer = setTimeout(() => this.connect(), Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** this.attempt++));
      }
    });
  }

  /** Liga; já ligada, não faz nada. */
  start(): void {
    if (this.id !== null) return;
    this.attempt = 0;
    this.connect();
  }

  /** Liga e diz se abriu nesta tentativa. */
  ready(): Promise<boolean> {
    if (this.open) return Promise.resolve(true);
    const opened = new Promise<boolean>((resolve) => this.waiting.push(resolve));
    this.start();
    return opened;
  }

  stop(): void {
    clearTimeout(this.timer);
    const id = this.id;
    this.id = null;
    this.open = false;
    this.settle(false);
    if (id !== null) this.screen.close(id);
  }

  dispose(): void {
    this.stop();
    this.unsubscribe();
  }

  send(packet: ScreenPacket): void {
    if (this.id !== null && this.open) this.screen.send(this.id, encodeScreen(packet));
  }

  private settle(open: boolean): void {
    for (const resolve of this.waiting.splice(0)) resolve(open);
  }

  private connect(): void {
    clearTimeout(this.timer);
    this.id = nextId++;
    this.screen.open(this.id);
  }
}
