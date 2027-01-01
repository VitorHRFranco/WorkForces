import {
  CLOSE_CODES,
  type AgentHello,
  type AgentInfo,
  type AgentState,
  type Cursor,
  type FrameBody,
  type PullRequest,
  samePr,
  type ServerToClient,
  type TerminalMouse,
} from "@workforces/protocol";

export type WatchResult = "ok" | "gone" | "denied" | "closed";
export type InputResult = "ok" | "denied";

/**
 * Com mais que isto por sair, quem assiste pula quadros e depois recebe a tela inteira daquele momento: numa internet lenta,
 * quadros velhos na fila só aumentam o atraso (#94). O que a última tela inteira pôs na fila não conta: senão ela mesma,
 * quando grande, faria pular o quadro seguinte e pedir outra tela inteira, sem fim.
 */
export const SLOW_VIEWER_BYTES = 64 * 1024;
/** Navegador com mais que isto pendente nos avisos gerais é desconectado (o welcome refaz o estado ao reconectar). */
export const SLOW_CLIENT_BYTES = 4 * 1024 * 1024;
export const AGENT_GRACE_MS = 30_000;
export const STALE_CHECK_MS = 200;

/**
 * O lado da ponte visto pelo Hub. As únicas entradas ao PTY são `remoteInput` (#73) e `remoteMouse` (#170), do colega que o
 * dono liberou, e a ponte confere de novo quem é antes de escrever.
 */
export interface BridgeLink {
  readonly tokenId: number;
  sendViewers(n: number): void;
  sendRemoteInput(userId: number, data: string): void;
  sendRemoteMouse(userId: number, mouse: TerminalMouse): void;
  sendShareRevoked(): void;
  close(code: number, reason: string): void;
}

export interface ClientLink {
  readonly userId: number;
  send(message: ServerToClient): void;
  bufferedAmount(): number;
  close(code: number, reason: string): void;
}

export interface Owner {
  readonly id: number;
  readonly name: string;
}

export type RegisterResult = { ok: true } | { ok: false; reason: "agent-id-taken" };

interface Screen {
  seq: number;
  cols: number;
  rows: number;
  cursor: Cursor;
  /** Quantas linhas acima do fim do histórico (#170); ausente = no fim. */
  back?: number;
  lines: string[];
}

interface AgentEntry {
  info: AgentInfo;
  link: BridgeLink | null;
  viewers: Set<ClientLink>;
  stale: Set<ClientLink>;
  /** Só existe enquanto há visitantes; nunca vai para o disco. */
  screen: Screen | null;
  removal: ReturnType<typeof setTimeout> | null;
  staleTimer: ReturnType<typeof setInterval> | null;
  /** A ponte anunciou `canShare` (#73). */
  canShare: boolean;
  /** A ponte anunciou `canMouse` (#170). */
  canMouse: boolean;
  /** Quem o dono deixou digitar (#73): só vale enquanto essa pessoa assiste este agente da mesa do dono. */
  shared: number | null;
}

export class Hub {
  private readonly agents = new Map<string, AgentEntry>();
  private readonly clients = new Set<ClientLink>();
  /** Quanto a última tela inteira de cada um pôs na fila dele. */
  private readonly keyBacklog = new WeakMap<ClientLink, number>();
  private readonly watching = new Map<ClientLink, string>();
  /** Quantos navegadores cada pessoa tem abertos (a troca de aba passa por 2 antes de voltar a 1). */
  private readonly online = new Map<number, number>();

  /** Um agente mudou: quantos estão trabalhando agora, com a ponte no ar (#176). */
  workingChanged: (working: number) => void = () => {};

  constructor(
    private readonly graceMs: number = AGENT_GRACE_MS,
    private readonly staleCheckMs: number = STALE_CHECK_MS,
    /** Regra de proximidade (spec 9): quem pode assistir os agentes de quem. */
    private readonly canWatch: (viewerId: number, ownerId: number) => boolean = () => true,
    /** Mesa fechada (spec 9, regra 3): ninguém assiste os agentes do dono, nem ele mesmo. */
    private readonly isDeskClosed: (ownerId: number) => boolean = () => false,
  ) {}

  /** O dono trocou de nome: os agentes dele passam a levar o nome novo (o aviso aos navegadores é o `playerRenamed`). */
  renameOwner(ownerId: number, name: string): void {
    for (const entry of this.agents.values()) {
      if (entry.info.ownerId === ownerId) entry.info = { ...entry.info, ownerName: name };
    }
  }

  registerAgent(owner: Owner, hello: AgentHello, link: BridgeLink): RegisterResult {
    const existing = this.agents.get(hello.agentId);
    if (existing && existing.info.ownerId !== owner.id) return { ok: false, reason: "agent-id-taken" };
    if (existing) {
      if (existing.link && existing.link !== link) existing.link.close(CLOSE_CODES.invalidMessage, "replaced by another connection");
      if (existing.removal) clearTimeout(existing.removal);
      existing.removal = null;
      existing.link = link;
      existing.screen = null;
      existing.canShare = hello.canShare === true;
      existing.canMouse = hello.canMouse === true;
      existing.shared = null;
      existing.info = { ...this.withoutShare(existing.info, existing.canShare), label: hello.label, connected: true };
      // A IA é a desta conexão; uma ponte que não diz não herda a da anterior.
      if (hello.ai === undefined) delete existing.info.ai;
      else existing.info.ai = hello.ai;
      this.broadcast({ type: "agentUpdated", agent: existing.info });
      if (existing.viewers.size > 0) link.sendViewers(existing.viewers.size);
      return { ok: true };
    }
    const entry: AgentEntry = {
      info: {
        id: hello.agentId,
        ownerId: owner.id,
        ownerName: owner.name,
        label: hello.label,
        status: "idle",
        connected: true,
        ownerAway: !this.online.has(owner.id),
        ...(hello.canShare === true ? { canShare: true } : {}),
        ...(hello.ai !== undefined ? { ai: hello.ai } : {}),
      },
      link,
      viewers: new Set(),
      stale: new Set(),
      screen: null,
      removal: null,
      staleTimer: null,
      canShare: hello.canShare === true,
      canMouse: hello.canMouse === true,
      shared: null,
    };
    this.agents.set(hello.agentId, entry);
    this.broadcast({ type: "agentAdded", agent: entry.info });
    return { ok: true };
  }

  agentFrame(link: BridgeLink, agentId: string, frame: FrameBody): void {
    const entry = this.current(link, agentId);
    if (!entry || entry.viewers.size === 0) return;
    if (frame.key) {
      entry.screen = { seq: frame.seq, cols: frame.cols, rows: frame.rows, cursor: frame.cursor, lines: new Array<string>(frame.rows).fill("") };
    } else if (!entry.screen || entry.screen.cols !== frame.cols || entry.screen.rows !== frame.rows) {
      return; // espera o quadro-chave
    }
    const screen = entry.screen;
    for (const [row, text] of frame.lines) screen.lines[row] = text;
    screen.seq = frame.seq;
    screen.cursor = frame.cursor;
    screen.back = frame.back;
    const message: ServerToClient = {
      type: "frame",
      agentId,
      seq: frame.seq,
      key: frame.key,
      cols: frame.cols,
      rows: frame.rows,
      cursor: frame.cursor,
      ...(frame.back !== undefined ? { back: frame.back } : {}),
      lines: frame.lines,
    };
    for (const viewer of entry.viewers) this.deliver(entry, viewer, message);
  }

  agentStatus(link: BridgeLink, agentId: string, state: AgentState): void {
    const entry = this.current(link, agentId);
    if (!entry) return;
    entry.info = { ...entry.info, status: state };
    this.broadcast({ type: "agentUpdated", agent: entry.info });
  }

  /** O dono deu outro nome ao agente (#83). */
  agentRenamed(link: BridgeLink, agentId: string, label: string): void {
    const entry = this.current(link, agentId);
    if (!entry || entry.info.label === label) return;
    entry.info = { ...entry.info, label };
    this.broadcast({ type: "agentUpdated", agent: entry.info });
  }

  /** O PR que o dono mostra aos colegas (#120): só ele, e só nos agentes dele. */
  setPr(userId: number, agentId: string, pr: PullRequest | null): void {
    const entry = this.agents.get(agentId);
    if (!entry || entry.info.ownerId !== userId || samePr(entry.info.pr ?? null, pr)) return;
    entry.info = { ...entry.info, pr };
    this.broadcast({ type: "agentUpdated", agent: entry.info });
  }

  agentDisconnected(link: BridgeLink, agentId: string): void {
    const entry = this.current(link, agentId);
    if (!entry) return;
    entry.link = null;
    entry.screen = null;
    entry.shared = null;
    entry.info = { ...this.withoutShare(entry.info, entry.canShare), connected: false };
    this.broadcast({ type: "agentUpdated", agent: entry.info });
    entry.removal = setTimeout(() => this.removeAgent(agentId), this.graceMs);
    entry.removal.unref();
  }

  /** A ponte encerrou de propósito (a IA terminou): o agente some na hora, sem prazo de reconexão. */
  agentEnded(link: BridgeLink, agentId: string): void {
    const entry = this.current(link, agentId);
    if (!entry) return;
    entry.link = null;
    entry.screen = null;
    if (entry.removal) clearTimeout(entry.removal);
    entry.removal = null;
    this.removeAgent(agentId);
  }

  addClient(link: ClientLink): AgentInfo[] {
    const count = (this.online.get(link.userId) ?? 0) + 1;
    this.online.set(link.userId, count);
    if (count === 1) this.setOwnerAway(link.userId, false);
    this.clients.add(link);
    return this.agentInfos();
  }

  /** Os agentes de agora, como o `welcome` os mostra. */
  agentInfos(): AgentInfo[] {
    return [...this.agents.values()].map((entry) => entry.info);
  }

  removeClient(link: ClientLink): void {
    this.unwatch(link);
    if (!this.clients.delete(link)) return;
    const count = (this.online.get(link.userId) ?? 1) - 1;
    if (count > 0) {
      this.online.set(link.userId, count);
      return;
    }
    this.online.delete(link.userId);
    this.setOwnerAway(link.userId, true);
  }

  /** Repetir o watch reenvia a tela (ressincronização). */
  watch(link: ClientLink, agentId: string): WatchResult {
    const entry = this.agents.get(agentId);
    if (!entry) {
      this.unwatch(link);
      return "gone";
    }
    if (this.isDeskClosed(entry.info.ownerId)) {
      this.unwatch(link);
      return "closed";
    }
    if (!this.canWatch(link.userId, entry.info.ownerId)) {
      this.unwatch(link);
      return "denied";
    }
    if (this.watching.get(link) === agentId) {
      this.sendScreen(entry, link);
      return "ok";
    }
    this.unwatch(link);
    entry.viewers.add(link);
    this.watching.set(link, agentId);
    this.sendScreen(entry, link);
    entry.link?.sendViewers(entry.viewers.size);
    this.syncWatchers(entry);
    return "ok";
  }

  /**
   * O dono liberou alguém (ou tirou) pela ponte (#73). Só vale para quem assiste este agente agora, da mesa do dono, com a
   * mesa aberta; senão a ponte recebe `shareRevoked` e ninguém fica liberado.
   */
  share(link: BridgeLink, agentId: string, userId: number | null): void {
    const entry = this.current(link, agentId);
    if (!entry || !entry.canShare) return;
    if (userId !== null && userId !== entry.info.ownerId && this.mayType(entry, userId)) return this.setShared(entry, userId);
    this.setShared(entry, null);
    if (userId !== null) link.sendShareRevoked();
  }

  /**
   * O que o colega digitou (#73): só segue à ponte se ele é o liberado, assiste este agente com esta aba, está na zona da
   * mesa e a mesa está aberta. A ponte confere de novo antes de escrever.
   */
  input(link: ClientLink, agentId: string, data: string): InputResult {
    const entry = this.typistEntry(link, agentId);
    if (!entry) return "denied";
    entry.link.sendRemoteInput(link.userId, data);
    return "ok";
  }

  /** O colega rolou ou clicou (#170): a mesma conferência da digitação, e só para uma ponte que entende. */
  mouse(link: ClientLink, agentId: string, mouse: TerminalMouse): InputResult {
    const entry = this.typistEntry(link, agentId);
    if (!entry?.canMouse) return "denied";
    entry.link.sendRemoteMouse(link.userId, mouse);
    return "ok";
  }

  /** Depois de um `move`: quem saiu da zona da mesa deixa de assistir. */
  recheckWatch(link: ClientLink): void {
    const agentId = this.watching.get(link);
    if (agentId === undefined) return;
    const entry = this.agents.get(agentId);
    if (entry && this.canWatch(link.userId, entry.info.ownerId)) return;
    this.unwatch(link);
    link.send({ type: "watchEnded", agentId, reason: "left-zone" });
  }

  /** O dono trocou de mesa (#63): quem assiste um agente dele e ficou fora da zona nova deixa de assistir (`left-zone`). */
  recheckOwner(ownerId: number): void {
    for (const [link, agentId] of [...this.watching]) {
      if (this.agents.get(agentId)?.info.ownerId === ownerId) this.recheckWatch(link);
    }
  }

  unwatch(link: ClientLink): void {
    const agentId = this.watching.get(link);
    if (agentId === undefined) return;
    this.watching.delete(link);
    const entry = this.agents.get(agentId);
    if (!entry) return;
    entry.viewers.delete(link);
    entry.stale.delete(link);
    if (entry.stale.size === 0) this.stopStaleTimer(entry);
    entry.link?.sendViewers(entry.viewers.size);
    if (entry.viewers.size === 0) entry.screen = null;
    if (entry.shared === link.userId && ![...entry.viewers].some((viewer) => viewer.userId === link.userId)) this.revokeShare(entry);
    this.syncWatchers(entry);
  }

  /** Mesa fechada: quem assiste os agentes do dono sai na hora, e as pontes param de mandar quadros (`viewers{0}`). */
  closeDesk(ownerId: number): void {
    for (const entry of this.agents.values()) {
      if (entry.info.ownerId === ownerId && entry.shared !== null) this.revokeShare(entry);
      if (entry.info.ownerId !== ownerId || entry.viewers.size === 0) continue;
      for (const viewer of entry.viewers) {
        this.watching.delete(viewer);
        viewer.send({ type: "watchEnded", agentId: entry.info.id, reason: "desk-closed" });
      }
      entry.viewers.clear();
      entry.stale.clear();
      this.stopStaleTimer(entry);
      entry.screen = null;
      entry.link?.sendViewers(0);
      this.syncWatchers(entry);
    }
  }

  closeBridgesForToken(tokenId: number): void {
    for (const entry of this.agents.values()) {
      const link = entry.link;
      if (link?.tokenId === tokenId) {
        link.close(CLOSE_CODES.unauthorized, "token revoked");
        this.agentDisconnected(link, entry.info.id);
      }
    }
  }

  /** Fecha as pontes do token e tira os agentes delas na hora, sem o prazo de reconexão: o token não volta (#71). */
  endBridgesForToken(tokenId: number): void {
    for (const entry of [...this.agents.values()]) {
      const link = entry.link;
      if (link?.tokenId === tokenId) {
        link.close(CLOSE_CODES.unauthorized, "token revoked");
        this.agentEnded(link, entry.info.id);
      }
    }
  }

  /** O agente em que quem usa esta aba pode mexer agora; null se não é o liberado, não assiste daqui ou saiu da mesa. */
  private typistEntry(link: ClientLink, agentId: string): (AgentEntry & { link: BridgeLink }) | null {
    const entry = this.agents.get(agentId);
    if (!entry?.link || entry.shared !== link.userId || this.watching.get(link) !== agentId) return null;
    return this.mayType(entry, link.userId) ? (entry as AgentEntry & { link: BridgeLink }) : null;
  }

  /** A pessoa assiste este agente agora, da zona da mesa do dono, e a mesa está aberta. */
  private mayType(entry: AgentEntry, userId: number): boolean {
    if (this.isDeskClosed(entry.info.ownerId) || !this.canWatch(userId, entry.info.ownerId)) return false;
    return [...entry.viewers].some((viewer) => viewer.userId === userId);
  }

  private setShared(entry: AgentEntry, userId: number | null): void {
    if (entry.shared === userId && (entry.info.sharedWith ?? null) === userId) return;
    entry.shared = userId;
    entry.info = { ...entry.info, sharedWith: userId };
    this.broadcast({ type: "agentUpdated", agent: entry.info });
  }

  /** Quem assiste agora, para o dono escolher quem libera (#73); só num agente que sabe compartilhar. */
  private syncWatchers(entry: AgentEntry): void {
    if (!entry.canShare) return;
    const ids = [...new Set([...entry.viewers].map((viewer) => viewer.userId))].sort((a, b) => a - b);
    const before = entry.info.watchers ?? [];
    if (ids.length === before.length && ids.every((id, index) => id === before[index])) return;
    entry.info = { ...entry.info, watchers: ids };
    this.broadcast({ type: "agentUpdated", agent: entry.info });
  }

  /** A permissão acabou do lado do servidor: todos sabem e a ponte também. */
  private revokeShare(entry: AgentEntry): void {
    if (entry.shared === null) return;
    this.setShared(entry, null);
    entry.link?.sendShareRevoked();
  }

  /** O agente sem permissão de ninguém (a ponte caiu ou trocou): `sharedWith` só fica se já foi anunciado. */
  private withoutShare(info: AgentInfo, canShare: boolean): AgentInfo {
    const { canShare: _canShare, sharedWith, watchers, ...rest } = info;
    return {
      ...rest,
      ...(canShare ? { canShare: true } : {}),
      ...(sharedWith !== undefined ? { sharedWith: null } : {}),
      ...(canShare && watchers !== undefined ? { watchers } : {}),
    };
  }

  private current(link: BridgeLink, agentId: string): AgentEntry | null {
    const entry = this.agents.get(agentId);
    return entry && entry.link === link ? entry : null;
  }

  private setOwnerAway(ownerId: number, away: boolean): void {
    for (const entry of this.agents.values()) {
      if (entry.info.ownerId !== ownerId || entry.info.ownerAway === away) continue;
      // Sem o app do dono, ninguém mais acompanha o CI: o PR sai, e volta quando ele voltar (#120).
      const { pr: _pr, ...rest } = entry.info;
      entry.info = { ...(away ? rest : entry.info), ownerAway: away };
      this.broadcast({ type: "agentUpdated", agent: entry.info });
    }
  }

  private removeAgent(agentId: string): void {
    const entry = this.agents.get(agentId);
    if (!entry || entry.link) return;
    this.stopStaleTimer(entry);
    for (const viewer of entry.viewers) {
      this.watching.delete(viewer);
      viewer.send({ type: "watchEnded", agentId, reason: "agent-gone" });
    }
    this.agents.delete(agentId);
    this.broadcast({ type: "agentRemoved", agentId });
  }

  private deliver(entry: AgentEntry, viewer: ClientLink, message: ServerToClient): void {
    if (entry.stale.has(viewer)) {
      if (this.isSlow(viewer) || !entry.screen) return;
      entry.stale.delete(viewer);
      this.sendKey(entry, viewer);
      return;
    }
    if (this.isSlow(viewer)) return this.markStale(entry, viewer);
    if (message.type === "frame" && message.key) this.sendMeasured(viewer, message);
    else viewer.send(message);
  }

  private isSlow(viewer: ClientLink): boolean {
    return viewer.bufferedAmount() > SLOW_VIEWER_BYTES + (this.keyBacklog.get(viewer) ?? 0);
  }

  private sendKey(entry: AgentEntry, viewer: ClientLink): void {
    this.sendMeasured(viewer, this.keyFrame(entry));
  }

  /** Manda uma tela inteira e anota quanto dela ficou na fila. */
  private sendMeasured(viewer: ClientLink, message: ServerToClient): void {
    const before = viewer.bufferedAmount();
    viewer.send(message);
    this.keyBacklog.set(viewer, Math.max(0, viewer.bufferedAmount() - before));
  }

  /** Tela guardada como quadro-chave; com a fila cheia, espera esvaziar (spec 10, visitante lento). */
  private sendScreen(entry: AgentEntry, link: ClientLink): void {
    if (!entry.screen) return;
    if (this.isSlow(link)) return this.markStale(entry, link);
    entry.stale.delete(link);
    this.sendKey(entry, link);
  }

  private markStale(entry: AgentEntry, viewer: ClientLink): void {
    entry.stale.add(viewer);
    if (!entry.staleTimer) {
      entry.staleTimer = setInterval(() => this.recoverStale(entry), this.staleCheckMs);
      entry.staleTimer.unref();
    }
  }

  /** Visitante lento recebe a tela inteira assim que a fila dele esvazia, mesmo com o agente parado. */
  private recoverStale(entry: AgentEntry): void {
    for (const viewer of entry.stale) {
      if (!entry.screen || this.isSlow(viewer)) continue;
      entry.stale.delete(viewer);
      this.sendKey(entry, viewer);
    }
    if (entry.stale.size === 0) this.stopStaleTimer(entry);
  }

  private stopStaleTimer(entry: AgentEntry): void {
    if (entry.staleTimer) clearInterval(entry.staleTimer);
    entry.staleTimer = null;
  }

  private keyFrame(entry: AgentEntry): ServerToClient {
    const screen = entry.screen!;
    return {
      type: "frame",
      agentId: entry.info.id,
      seq: screen.seq,
      key: true,
      cols: screen.cols,
      rows: screen.rows,
      cursor: screen.cursor,
      ...(screen.back !== undefined ? { back: screen.back } : {}),
      lines: screen.lines.map((text, row): [number, string] => [row, text]),
    };
  }

  /** Manda a todos os navegadores (menos `except`, se houver). */
  broadcast(message: ServerToClient, except?: ClientLink): void {
    if (message.type === "agentUpdated" || message.type === "agentRemoved") {
      this.workingChanged([...this.agents.values()].filter(({ info }) => info.connected && info.status === "working").length);
    }
    for (const client of this.clients) {
      if (client === except) continue;
      if (client.bufferedAmount() > SLOW_CLIENT_BYTES) {
        client.close(CLOSE_CODES.rateLimited, "connection too slow");
        continue;
      }
      client.send(message);
    }
  }
}
