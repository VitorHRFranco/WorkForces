import { canShareAt, CLOSE_CODES, parseScreen, samePlace, SCREEN, screenBitrate, type ScreenEndReason, type ScreenPacket, type ScreenPlace, type ScreenRefusal, type ScreenShare, type ServerToClient } from "@workforces/protocol";
import type { WebSocket } from "ws";
import { ByteBudget, MessageRate } from "./rate.js";
import type { World } from "./world.js";

/** Com mais que isto na fila de quem assiste, ele espera o próximo quadro inteiro: a fila só cresceria, e a imagem atrasaria. */
const SLOW_VIEWER_BYTES = 512 * 1024;
/** Quem ficou para trás só volta a receber com a fila quase vazia. */
const CAUGHT_UP_BYTES = 64 * 1024;
/** O que uma tela manda: 4 Mbps em média, com folga para um quadro inteiro no começo. */
const BUDGET_BYTES = SCREEN.maxPacketBytes;
const BUDGET_WINDOW_MS = 2_000;
/** Um quadro inteiro pesa para todos: no máximo um por segundo para quem chega, e a cada 5 s para quem ficou para trás. */
const KEY_GAP_MS = 1_000;
/** Uma tela tem 15 quadros por segundo; a folga é para os que chegam juntos depois de uma travada. */
const PACKETS_PER_SECOND = 60;
/** O som são 50 pacotes por segundo, contados à parte: ele não tira a vez da imagem. */
const SOUNDS_PER_SECOND = 100;
/** Recomeços com pressa por pessoa: além disso, ela espera como quem ficou para trás. */
const HURRIES = 3;
const HURRY_WINDOW_MS = 10_000;
const SLOW_KEY_GAP_MS = 5_000;
const LOWER_GAP_MS = 2_000;
const RAISE_AFTER_MS = 10_000;
/** A internet não acompanha: até um quarto da qualidade. */
const MAX_CUT = 4;

interface Viewer {
  /** Já tem um quadro inteiro, e todos os seguintes. */
  synced: boolean;
  /** Acabou de chegar: o primeiro pedido por ele sai logo. Os seguintes esperam, para não entupir uma internet lenta. */
  fresh: boolean;
  /** Ficou para trás desde a última conferência. */
  lagged: boolean;
}

interface Share {
  readonly id: number;
  readonly place: ScreenPlace;
  readonly userId: number;
  /** Quem está no lugar e sabe da tela, com quem compartilha. */
  readonly present: Set<number>;
  readonly viewers: Map<number, Viewer>;
  readonly hurries: Map<number, MessageRate>;
  readonly budget: ByteBudget;
  bitrate: number;
  cut: number;
  cutAt: number;
  keyAskedAt: number;
  preview?: string;
}

/** Repassa a tela compartilhada (#118) a quem está no mesmo lugar. Nada é gravado, nem vai para o log. */
export class ScreenRelay {
  private readonly links = new Map<number, WebSocket>();
  private readonly shares = new Map<number, Share>();
  private nextId = 1;

  constructor(
    private readonly world: World,
    private readonly now: () => number,
    private readonly notify: (userId: number, message: ServerToClient) => void,
    /** Alguém começou ou parou de mostrar a tela. */
    private readonly live: (userId: number, active: boolean) => void,
  ) {}

  /** A conexão da tela, para mandar e para receber; a anterior, se houver, cai. */
  attach(userId: number, ws: WebSocket): void {
    this.unlink(userId);
    this.links.set(userId, ws);
    const rate = new MessageRate(PACKETS_PER_SECOND, 1000, this.now);
    const soundRate = new MessageRate(SOUNDS_PER_SECOND, 1000, this.now);
    ws.on("message", (data, isBinary) => {
      if (!isBinary) return ws.close(CLOSE_CODES.invalidMessage, "binary only");
      if (this.links.get(userId) !== ws) return;
      const packet = parseScreen(data as Buffer);
      if (packet?.sound) {
        if (soundRate.allow()) this.relaySound(userId, packet.id, data as Buffer);
      } else if (rate.allow()) this.relay(userId, packet, data as Buffer);
      else this.lose(userId);
    });
    ws.on("close", () => {
      if (this.links.get(userId) === ws) this.unlink(userId);
    });
    for (const share of this.shares.values()) {
      const viewer = share.viewers.get(userId);
      if (!viewer) continue;
      // Quem pediu para ver antes de a conexão abrir ainda não gastou a pressa.
      if (viewer.fresh) this.askKey(share);
      else this.restart(share, userId);
      this.tell(share);
    }
    this.retune();
  }

  start(userId: number, place: ScreenPlace): number | ScreenRefusal {
    if (!samePlace(this.world.screenPlaceOf(userId), place) || !this.world.canShareScreen(userId, place)) return "notHere";
    if (this.shareIn(place)) return "busy";
    if (this.links.get(userId)?.readyState !== 1) return "connection";
    const id = this.nextId++;
    const budget = new ByteBudget(BUDGET_BYTES, BUDGET_WINDOW_MS, this.now);
    const never = Number.NEGATIVE_INFINITY;
    const share: Share = { id, place, userId, present: new Set(), viewers: new Map(), hurries: new Map(), budget, bitrate: 0, cut: 1, cutAt: never, keyAskedAt: never };
    this.shares.set(id, share);
    for (const player of this.world.online()) {
      if (samePlace(this.world.screenPlaceOf(player.id), place)) share.present.add(player.id);
    }
    this.notify(userId, { type: "screenAccepted", id });
    this.live(userId, true);
    this.tell(share);
    this.retune();
    return id;
  }

  /** A miniatura para quem ainda não assiste; fica só na memória, enquanto a tela está no ar. */
  preview(userId: number, id: number, image: string): void {
    const share = this.shares.get(id);
    if (share?.userId !== userId) return;
    share.preview = image;
    this.tell(share);
  }

  /** De quem é a tela, e onde; null se já acabou. */
  find(id: number): { userId: number; place: ScreenPlace } | null {
    return this.shares.get(id) ?? null;
  }

  stop(id: number, reason: ScreenEndReason, by?: string): void {
    const share = this.shares.get(id);
    if (!share) return;
    this.shares.delete(id);
    this.live(share.userId, false);
    this.notify(share.userId, { type: "screenEnded", id, reason, ...(by !== undefined ? { by } : {}) });
    for (const userId of share.present) this.notify(userId, { type: "screenState", share: null });
    this.retune();
  }

  /** `active` de novo, já assistindo: a imagem não abriu, e a pessoa recomeça de um quadro inteiro. */
  watch(userId: number, id: number, active: boolean): void {
    const share = this.shares.get(id);
    if (!share || share.userId === userId || !samePlace(this.world.screenPlaceOf(userId), share.place)) return;
    const known = share.viewers.has(userId);
    if (active) this.restart(share, userId);
    else share.viewers.delete(userId);
    if (known === active) return;
    this.tell(share);
    this.retune();
  }

  /** Alguém mudou de lugar, ou uma mesa mudou de dono (sem `userId`: confere todos). */
  recheck(userId?: number): void {
    if (this.shares.size === 0) return;
    const ids = userId === undefined ? this.world.online().map((player) => player.id) : [userId];
    // Primeiro as saídas de todas as telas: o app fica com o último aviso, e um "acabou" depois do da mesa vizinha a esconderia.
    for (const share of [...this.shares.values()]) {
      for (const id of ids) {
        const here = samePlace(this.world.screenPlaceOf(id), share.place);
        if (share.userId === id && (!here || !this.world.canShareScreen(id, share.place))) {
          this.stop(share.id, "leftPlace");
          break;
        }
        if (here || !share.present.has(id)) continue;
        this.notify(id, { type: "screenState", share: null });
        this.forget(share, id);
      }
    }
    for (const share of this.shares.values()) {
      for (const id of ids) {
        if (share.present.has(id) || !samePlace(this.world.screenPlaceOf(id), share.place)) continue;
        share.present.add(id);
        this.notify(id, { type: "screenState", share: this.view(share) });
      }
    }
  }

  /** Saiu do escritório, foi expulsa, ou a sessão acabou: para de ver e de mostrar na hora. */
  drop(userId: number): void {
    this.unlink(userId);
    for (const share of [...this.shares.values()]) this.forget(share, userId);
  }

  shareIn(place: ScreenPlace): ScreenShare | null {
    for (const share of this.shares.values()) if (samePlace(share.place, place)) return this.view(share);
    return null;
  }

  /** A cada segundo: pede os quadros inteiros que faltam e ajusta a qualidade a quem ficou para trás. */
  tick(): void {
    const now = this.now();
    for (const share of this.shares.values()) {
      this.askKey(share);
      const viewers = this.receiving(share);
      const lagging = viewers.filter((viewer) => viewer.lagged).length;
      for (const viewer of viewers) viewer.lagged = false;
      if (lagging * 2 > viewers.length && share.cut < MAX_CUT && now - share.cutAt >= LOWER_GAP_MS) {
        share.cut *= 2;
        share.cutAt = now;
      } else if (lagging > 0) share.cutAt = Math.max(share.cutAt, now - LOWER_GAP_MS);
      else if (share.cut > 1 && now - share.cutAt >= RAISE_AFTER_MS) {
        share.cut /= 2;
        share.cutAt = now;
      }
    }
    this.retune();
  }

  /** Um pedaço de som perdido não estraga os seguintes: quem está para trás só fica sem ele. */
  private relaySound(userId: number, id: number, bytes: Buffer): void {
    const share = this.shares.get(id);
    if (share?.userId !== userId || !share.budget.allow(bytes.length)) return;
    for (const viewerId of share.viewers.keys()) {
      const ws = this.links.get(viewerId);
      if (ws?.readyState !== 1 || !samePlace(this.world.screenPlaceOf(viewerId), share.place) || ws.bufferedAmount > SLOW_VIEWER_BYTES) continue;
      ws.send(bytes);
    }
  }

  private relay(userId: number, packet: ScreenPacket | null, bytes: Buffer): void {
    const share = packet ? this.shares.get(packet.id) : undefined;
    if (!packet || share?.userId !== userId) return;
    const fits = share.budget.allow(bytes.length);
    for (const [viewerId, viewer] of share.viewers) {
      // Sem um pedaço, os seguintes só borrariam a imagem.
      if (!fits) {
        viewer.synced = false;
        continue;
      }
      if (!packet.key && !viewer.synced) continue;
      const ws = this.links.get(viewerId);
      if (ws?.readyState !== 1 || !samePlace(this.world.screenPlaceOf(viewerId), share.place)) continue;
      if (ws.bufferedAmount > SLOW_VIEWER_BYTES) {
        viewer.synced = false;
        viewer.lagged = true;
        continue;
      }
      viewer.synced = true;
      ws.send(bytes);
    }
  }

  /** Passou do limite, e o pacote ficou de fora: sem ele, os seguintes só borrariam a imagem. */
  private lose(userId: number): void {
    for (const share of this.shares.values()) {
      if (share.userId === userId) for (const viewer of share.viewers.values()) viewer.synced = false;
    }
  }

  private restart(share: Share, userId: number): void {
    const hurry = share.hurries.get(userId) ?? new MessageRate(HURRIES, HURRY_WINDOW_MS, this.now);
    share.hurries.set(userId, hurry);
    share.viewers.set(userId, { synced: false, fresh: hurry.allow(), lagged: false });
    this.askKey(share);
  }

  private askKey(share: Share): void {
    let gap = Number.POSITIVE_INFINITY;
    for (const [userId, viewer] of share.viewers) {
      const ws = this.links.get(userId);
      if (viewer.synced || ws?.readyState !== 1) continue;
      if (ws.bufferedAmount > CAUGHT_UP_BYTES) viewer.lagged = true;
      else gap = Math.min(gap, viewer.fresh ? KEY_GAP_MS : SLOW_KEY_GAP_MS);
    }
    if (this.now() - share.keyAskedAt < gap || gap === Number.POSITIVE_INFINITY) return;
    share.keyAskedAt = this.now();
    for (const [userId, viewer] of share.viewers) if (this.links.get(userId)?.readyState === 1) viewer.fresh = false;
    this.notify(share.userId, { type: "screenTune", id: share.id, bitrate: this.bitrateOf(share), keyFrame: true });
  }

  /** Quem recebe de fato: com a conexão da tela de pé. */
  private receiving(share: Share): Viewer[] {
    return [...share.viewers].flatMap(([userId, viewer]) => (this.links.get(userId)?.readyState === 1 ? [viewer] : []));
  }

  private bitrateOf(share: Share): number {
    let viewers = 0;
    for (const one of this.shares.values()) viewers += this.receiving(one).length;
    return Math.max(SCREEN.minBitrate, Math.round(screenBitrate(viewers) / share.cut));
  }

  private retune(): void {
    for (const share of this.shares.values()) {
      const bitrate = this.bitrateOf(share);
      if (bitrate === share.bitrate) continue;
      share.bitrate = bitrate;
      this.notify(share.userId, { type: "screenTune", id: share.id, bitrate, keyFrame: false });
    }
  }

  /** A pessoa não está mais no lugar desta tela. */
  private forget(share: Share, userId: number): void {
    share.present.delete(userId);
    if (!share.viewers.delete(userId)) return;
    this.tell(share);
    this.retune();
  }

  private unlink(userId: number): void {
    const ws = this.links.get(userId);
    if (!ws) return;
    this.links.delete(userId);
    ws.terminate();
    for (const share of [...this.shares.values()]) {
      if (share.userId === userId) this.stop(share.id, "connection");
      else if (share.viewers.has(userId)) this.tell(share);
    }
    this.retune();
  }

  private tell(share: Share): void {
    const message: ServerToClient = { type: "screenState", share: this.view(share) };
    for (const userId of share.present) this.notify(userId, message);
  }

  private view(share: Share): ScreenShare {
    const name = this.world.online().find((player) => player.id === share.userId)?.name ?? "?";
    return { id: share.id, place: share.place, userId: share.userId, name, viewers: this.receiving(share).length, ...(share.preview !== undefined ? { preview: share.preview } : {}) };
  }
}
