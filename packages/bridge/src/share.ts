import type { AgentUser, ShareChanged, TerminalMouse } from "@workforces/protocol";

/**
 * A segunda trava do compartilhamento (#73), no computador do dono: só o colega que o dono liberou agora, pelo app,
 * escreve no PTY. Não depende do servidor: um servidor com bug ou de terceiros não digita no agente de quem não liberou.
 */
export class ShareGate {
  private userId: number | null = null;

  set(userId: number | null): void {
    this.userId = userId;
  }

  accept(userId: number): boolean {
    return this.userId !== null && userId === this.userId;
  }

  get current(): number | null {
    return this.userId;
  }
}

export interface RemoteShareDeps {
  /** O nome do agente no escritório, para o log; null antes do `start`. */
  label(): string | null;
  /** Escreve no PTY (o mesmo caminho da digitação do dono). */
  write(data: string): void;
  /** Entrega o mouse ao programa, ou rola o histórico (#170). true: foi um clique, e ele chegou ao programa. */
  mouse(mouse: TerminalMouse): boolean;
  /** Avisa o servidor; false se a conexão não está aberta. */
  send(message: ShareChanged): boolean;
  log(message: string): void;
  /** A trava mudou: o app do dono fica sabendo quem a ponte aceita (e pode tirar mesmo que o servidor diga outra coisa). */
  onChange?(userId: number | null): void;
  /** O colega digitou ou clicou (#172): vai ao histórico do dono. Numa rajada, um aviso a cada `USE_EVERY_MS`. */
  onUse?(by: AgentUser): void;
  now?(): number;
}

/** Menos que os 3 s parados que separam dois períodos de trabalho: nenhum período usado fica sem aviso. */
const USE_EVERY_MS = 2_000;

/** A permissão vista pela ponte: nasce no app (`share`), acaba no app, no servidor (`shareRevoked`) ou ao reconectar. O log nunca leva o que foi digitado. */
export class RemoteShare {
  private readonly gate = new ShareGate();
  private name: string | null = null;
  /** O último aviso de uso; zera a cada mudança da permissão. */
  private usedAt = Number.NEGATIVE_INFINITY;
  private user: AgentUser | null = null;
  /** Uma rajada recusada vira uma linha só no log, até a permissão mudar. */
  private refusedLogged = false;

  constructor(private readonly deps: RemoteShareDeps) {}

  /** O dono liberou alguém (ou tirou, null) pelo app. */
  local(userId: number | null, name?: string): void {
    this.change(userId, name);
    // O servidor não ficou sabendo (sem conexão, fila cheia): a trava volta a fechar em vez de ficar armada às escondidas.
    if (!this.deps.send({ type: "shareChanged", userId }) && userId !== null) this.change(null);
  }

  /** Quem a ponte aceita agora. */
  get current(): number | null {
    return this.gate.current;
  }

  /** O servidor revogou (o colega saiu da mesa ou do escritório, a mesa fechou). */
  revoked(): void {
    this.change(null);
  }

  /** A conexão com o escritório reabriu: o servidor começou sem ninguém, e a ponte também. */
  reset(): void {
    this.change(null);
  }

  /** O que o colega digitou: só chega ao PTY se é quem o dono liberou agora (conferido na hora de escrever). */
  remoteInput(userId: number, data: string): boolean {
    if (!this.accept(userId)) return false;
    this.deps.write(data);
    this.used();
    return true;
  }

  /** O colega rolou ou clicou (#170): a mesma trava da digitação. */
  remoteMouse(userId: number, mouse: TerminalMouse): boolean {
    if (!this.accept(userId)) return false;
    if (this.deps.mouse(mouse)) this.used();
    return true;
  }

  private used(): void {
    const now = (this.deps.now ?? Date.now)();
    if (this.user === null || now - this.usedAt < USE_EVERY_MS) return;
    this.usedAt = now;
    this.deps.onUse?.(this.user);
  }

  private accept(userId: number): boolean {
    if (this.gate.accept(userId)) return true;
    if (!this.refusedLogged) this.deps.log(`remote input refused (user ${userId})`);
    this.refusedLogged = true;
    return false;
  }

  private change(userId: number | null, name?: string): void {
    const before = this.gate.current;
    this.refusedLogged = false;
    if (before === userId) return;
    const agent = this.deps.label() ?? "this agent";
    if (before !== null) this.deps.log(`${this.name ?? `user ${before}`} can no longer type in ${agent}`);
    this.gate.set(userId);
    this.usedAt = Number.NEGATIVE_INFINITY;
    this.user = userId === null ? null : { userId, ...(name === undefined ? {} : { name }) };
    this.name = userId === null ? null : (name ?? `user ${userId}`);
    if (userId !== null) this.deps.log(`${this.name} can type in ${agent}`);
    this.deps.onChange?.(userId);
  }
}
