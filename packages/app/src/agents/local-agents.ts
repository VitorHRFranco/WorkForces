import type { OpenAgent } from "./agent-choice.js";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { CHANNEL_PREFIX, channelPath, isChannelId } from "@workforces/bridge/channel";
import {
  LOCAL_INPUT_MAX,
  LOCAL_PROTOCOL_VERSION,
  type AgentAttention,
  type AgentState,
  type AgentToApp,
  type AgentUser,
  type CiEnd,
  type HistoryPerson,
  type LocalAgentEvent,
  type LocalAgentInfo,
  type LocalPullRequest,
  type LocalRename,
  type LocalStart,
  type LocalStop,
  type PastePart,
  type TerminalMouse,
  type QuotaAnswer,
} from "@workforces/protocol";
import { AgentChannelClient, ProtocolRefused } from "./channel-client.js";
import type { PrRead } from "./gh.js";
import { PrWatch, type PR_WAITS } from "./pr-watch.js";
import { QuotaCache } from "./quota-cache.js";
import type { AgentRecord, AgentRecordStore } from "./records.js";

export interface LocalAgentsDeps {
  /** Onde ficam os canais (`\\.\pipe\` no Windows). */
  dir: string;
  /** Começo do nome dos canais; o padrão é o do invólucro (os testes usam um próprio). */
  prefix?: string;
  /** Os agentes que este app abriu: o `scan` só conecta aos canais registrados. */
  records: Pick<AgentRecordStore, "list" | "add" | "remove">;
  emit(event: LocalAgentEvent): void;
  log(message: string): void;
  /**
   * Quem serve o canal (#18): no Windows, o app só conecta a um pipe servido por um processo do mesmo usuário. "busy": o
   * pipe não aceitou mais um cliente agora (tenta de novo). Sem isto (Linux, macOS, testes), a pasta 0700 já garante o dono.
   */
  owner?(path: string): Promise<"mine" | "other" | "busy" | "missing">;
  /** Mudanças de estado dos agentes locais para o histórico (#74). */
  onState?(agentId: string, alias: string, folder: string, state: "working" | "idle" | "closed", owner: { office: string; user: string; pin?: string | null }): void;
  /** Um colega liberado digitou ou clicou num agente (#172). */
  onUse?(agentId: string, person: HistoryPerson): void;
  /** Lê o PR do ramo em que a pasta está (#120); sem isto, nenhum agente mostra PR. */
  readPr?(folder: string): Promise<PrRead>;
  prWaits?: typeof PR_WAITS;
  /** O CI do PR em que estes agentes trabalham acabou (#120). */
  onCiEnd?(agentIds: string[], pr: LocalPullRequest, end: CiEnd): void;
}

/** De qual escritório e conta é o agente, para o histórico (#74) filtrar como o `list`. */
const ownerOf = (record: AgentRecord) => ({ office: record.office, user: record.user, ...(record.pin !== undefined ? { pin: record.pin } : {}) });

interface Entry {
  client: AgentChannelClient;
  /** A conta que entregou o `start`: "Meus agentes" mostra o agente só a ela. */
  record: AgentRecord;
  state: AgentState;
  watched: boolean;
  /** O aviso de agora (#72). */
  attention: AgentAttention;
  /** Quem espera a resposta do `readQuota` (#92). */
  quotaWaiters: ((answer: QuotaAnswer | null) => void)[];
  /** O último colega que este app liberou, como ele estava (#172). */
  guest: HistoryPerson | null;
}

const RETRY_MS = 250;
/** Um registro sem canal na pasta só sai na segunda busca seguida: uma listagem que deixasse passar um agente vivo o perderia de vez. */
const GONE_AFTER_SCANS = 2;
const DELIVER_TIMEOUT_MS = 20_000;
const CONNECT_TRY_MS = 3_000;
/** A ponte desiste da leitura da cota em 15 s; passando disto, ela não vai responder. */
const QUOTA_TIMEOUT_MS = 20_000;
/** No Claude, a ponte já tem a resposta: uma ocupada não segura as outras. */
const CLAUDE_QUOTA_TIMEOUT_MS = 2_000;

const withPr = (pr: LocalPullRequest | null | undefined) => (pr === undefined ? {} : { pr });
const isWindows = () => process.platform === "win32";
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Os agentes deste computador, achados pelo canal local de cada um. */
export class LocalAgents {
  /** Por id do canal: só entram os que já receberam `start`. */
  private readonly entries = new Map<string, Entry>();
  /**
   * Canais com uma conexão a caminho, de `deliver` ou de `adopt`: é de propósito o mesmo conjunto, para a busca (que adota)
   * nunca abrir uma segunda conexão com o canal que está recebendo o `start`.
   */
  private readonly connecting = new Set<string>();
  /** Canal → a conexão que uma busca está fazendo. */
  private readonly adopting = new Map<string, Promise<void>>();
  /** Buscas em andamento: só a que começa sozinha conta as faltas (duas ao mesmo tempo veem quase a mesma listagem). */
  private scanning = 0;
  /** Canal registrado que faltou na pasta → quantas buscas seguidas sem ele. */
  private missing = new Map<string, number>();
  private closedAll = false;
  private readonly quotas = new QuotaCache();

  private readonly prs: PrWatch | null;

  constructor(private readonly deps: LocalAgentsDeps) {
    this.prs = deps.readPr
      ? new PrWatch(
          deps.readPr,
          (agentIds, pr) => agentIds.forEach((agentId) => deps.emit({ type: "pr", agentId, pr })),
          (agentIds, pr, end) => deps.onCiEnd?.(agentIds, pr, end),
          deps.prWaits,
        )
      : null;
  }

  /**
   * Conecta aos agentes registrados que ainda não temos. Um canal sem registro nunca é tocado: pode ser de outro usuário
   * do Windows com o nome certo. Registro sem canal na pasta em duas buscas seguidas é de agente que terminou, e sai.
   * Recusa ou demora: ignora.
   */
  async scan(): Promise<void> {
    const counts = this.scanning === 0;
    this.scanning++;
    try {
      if ((await this.dirState()) !== "ok") return;
      // Os registros antes da pasta: um registro novo é de canal que já existia, e a listagem seguinte o encontra.
      const records = this.deps.records.list();
      let names: string[];
      try {
        names = await readdir(this.deps.dir);
      } catch (error) {
        this.deps.log(`não consegui listar os canais dos agentes: ${errorMessage(error)}`);
        return;
      }
      const present = new Set(names.filter((name) => name.startsWith(this.prefix)).map((name) => name.slice(this.prefix.length)));
      const gone = this.countMissing(records, present, counts);
      if (gone.length > 0) this.deps.records.remove(gone);
      const before = this.snapshot();
      await Promise.all(records.filter((record) => present.has(record.channelId)).map((record) => this.adopt(record)));
      if (this.snapshot() !== before) this.deps.emit({ type: "changed" });
    } finally {
      this.scanning--;
    }
  }

  /** Manda o `start` a um agente recém-aberto; true quando ele confirma o escritório. Confirmado, o agente fica registrado em nome de `owner`. */
  async deliver(channelId: string, start: LocalStart, owner: { user: string; folder?: string; pin?: string | null; slot?: string }, timeoutMs = DELIVER_TIMEOUT_MS): Promise<boolean> {
    if (!isChannelId(channelId)) return false;
    const deadline = Date.now() + timeoutMs;
    const left = () => deadline - Date.now();
    // Enquanto entregamos, o `scan` não pode conectar a este canal: um `hello` novo derruba o nosso.
    this.connecting.add(channelId);
    try {
      while (!this.closedAll && left() > 0) {
        const dir = await this.dirState();
        if (dir === "unsafe") return false;
        if (dir === "ok") {
          let client: AgentChannelClient | null = null;
          // No Windows, o pipe tem que ser de um processo deste usuário (#18); ainda sem pipe, ou ocupado, tenta de novo.
          const served = (await this.deps.owner?.(this.pathOf(channelId)).catch(() => "busy" as const)) ?? "mine";
          if (served === "mine") {
            try {
              client = await AgentChannelClient.connect(this.pathOf(channelId), Math.max(1, Math.min(CONNECT_TRY_MS, left())));
            } catch {
              // O invólucro ainda não abriu o canal: tenta de novo.
            }
          }
          if (client) {
            // O `start` vale uma vez no invólucro, e `sendStart` não o repete se o escritório já confere.
            if (!this.closedAll && (await this.sendStart(client, start, Math.max(1, left())))) {
              // Registra mesmo se o app estiver saindo: o agente segue rodando, e o próximo início o acha pelo registro.
              const record: AgentRecord = { channelId, agentId: client.info.agentId, office: start.server, user: owner.user, at: Date.now() };
              if (owner.folder !== undefined) record.folder = owner.folder;
              if (owner.pin !== undefined) record.pin = owner.pin;
              if (owner.slot !== undefined) record.slot = owner.slot;
              this.deps.records.add(record);
              if (this.closedAll) {
                client.close();
                return false;
              }
              this.register(channelId, client, record);
              this.deps.emit({ type: "changed" });
              return true;
            }
            client.close();
          }
        }
        await sleep(Math.max(0, Math.min(RETRY_MS, left())));
      }
      return false;
    } finally {
      this.connecting.delete(channelId);
    }
  }

  /**
   * Os agentes da conta num escritório. `office` é o endereço de agora ou a lista com os de antes de um "Trocar endereço"
   * (#17); com `pin`, um agente registrado com outro pino é de outro escritório no mesmo endereço e fica de fora.
   */
  list(office: string | readonly string[], user: string, pin?: string | null): LocalAgentInfo[] {
    const urls = typeof office === "string" ? [office] : office;
    const agents: LocalAgentInfo[] = [];
    for (const { client, record, state, attention } of this.entries.values()) {
      const { info } = client;
      if (!urls.includes(record.office) || record.user !== user || info.office !== record.office) continue;
      if (pin !== undefined && record.pin !== undefined && record.pin !== pin) continue;
      agents.push({ agentId: info.agentId, label: info.label ?? "", office: record.office, state, cols: info.cols, rows: info.rows, attention, ai: info.ai ?? "claude", canManage: info.canManage === true, ...(info.sharedWith !== undefined ? { sharedWith: info.sharedWith } : {}), ...withPr(this.pr(info.agentId)) });
    }
    return agents;
  }

  /**
   * Todos os agentes abertos neste computador (canal vivo), de qualquer escritório ou conta, com a pasta do registro. O
   * nome é o da chamada, e não o que o dono deu depois (#83): é ele que diz qual é o próximo livre da pasta.
   */
  openAgents(): OpenAgent[] {
    return [...this.entries.values()].map(({ client, record }) => ({ agentId: client.info.agentId, label: record.slot ?? client.info.label ?? "", folder: record.folder ?? null, ai: client.info.ai ?? "claude" }));
  }

  watch(agentId: string): void {
    const entry = this.find(agentId);
    if (!entry) return;
    entry.watched = true;
    entry.client.send({ type: "watch" });
  }

  unwatch(agentId: string): void {
    const entry = this.find(agentId);
    if (!entry) return;
    entry.watched = false;
    entry.client.send({ type: "unwatch" });
  }

  /** Digitação do painel do dono; só vai se o agente existe e a mensagem cabe no limite do canal. */
  /** O dono viu o aviso do agente (#72): apaga aqui e na ponte, para não voltar ao reabrir a página ou o app. */
  seen(agentId: string): void {
    const entry = this.find(agentId);
    if (!entry || entry.attention === null) return;
    entry.attention = null;
    this.deps.emit({ type: "attention", agentId, kind: null });
    // Só a ponte que manda o aviso no `info` entende o `seen`: a antiga fecharia o canal com uma mensagem desconhecida.
    if (entry.client.info.attention !== undefined) entry.client.send({ type: "seen" });
  }

  /**
   * O dono deixa um colega digitar neste agente, ou tira (null) (#73). Só vai à ponte que anuncia `canShare` no `info`:
   * a antiga fecharia o canal com uma mensagem que não conhece.
   */
  share(agentId: string, userId: number | null, name?: string, appearance?: unknown): boolean {
    const entry = this.find(agentId);
    if (!entry || entry.client.info.canShare !== true) return false;
    if (userId !== null) entry.guest = { userId, name: name ?? "", ...(appearance ? { appearance } : {}) };
    return entry.client.send(name === undefined ? { type: "share", userId } : { type: "share", userId, name });
  }

  /** O nome novo do agente (#83): a ponte muda o dela, avisa o escritório e responde com outro `info`. */
  rename(agentId: string, label: string): boolean {
    return this.manage(agentId, { type: "rename", label });
  }

  /** Encerra o agente (#83): a ponte para a IA e fecha o canal, e ele some daqui. */
  stop(agentId: string): boolean {
    return this.manage(agentId, { type: "stop" });
  }

  /** O PR do agente (#120); undefined enquanto não se sabe. */
  pr(agentId: string): LocalPullRequest | null | undefined {
    return this.prs?.of(agentId);
  }

  refreshPr(agentId: string): void {
    this.prs?.refresh(agentId);
  }

  /** A cota da IA deste agente (#92); null quando a ponte dele não sabe ler. */
  async quota(agentId: string): Promise<QuotaAnswer | null> {
    const entry = this.find(agentId);
    return entry ? this.quotaOf(entry) : null;
  }

  private async quotaOf(entry: Entry): Promise<QuotaAnswer | null> {
    const { info } = entry.client;
    if (info.canQuota !== true) return null;
    const ai = info.ai ?? "claude";
    const others = [...this.entries.values()].filter((other) => other !== entry && other.client.info.canQuota === true && (other.client.info.ai ?? "claude") === ai);
    return this.quotas.read(ai, async () => {
      if (ai === "claude") {
        // Cada sessão só sabe da última resposta dela: vale a mais nova entre todas.
        const answers = await Promise.all([entry, ...others].map((each) => this.askQuota(each, CLAUDE_QUOTA_TIMEOUT_MS)));
        const quota = answers.reduce<QuotaAnswer["quota"]>((newest, answer) => (answer?.quota && (newest === null || answer.quota.readAt > newest.readAt) ? answer.quota : newest), null);
        return { quota, pending: answers[0]?.pending === true };
      }
      for (const each of [entry, ...others]) {
        const answer = await this.askQuota(each, QUOTA_TIMEOUT_MS);
        if (answer) return answer;
      }
      return null;
    });
  }

  private askQuota(entry: Entry, timeoutMs: number): Promise<QuotaAnswer | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish(null), timeoutMs);
      const finish = (answer: QuotaAnswer | null) => {
        clearTimeout(timer);
        resolve(answer);
      };
      entry.quotaWaiters.push(finish);
      if (!entry.client.send({ type: "readQuota" })) finish(null);
    });
  }

  /** Só vai à ponte que anuncia `canManage`: a antiga fecharia o canal com uma mensagem que não conhece. */
  private manage(agentId: string, message: LocalRename | LocalStop): boolean {
    const entry = this.find(agentId);
    return entry?.client.info.canManage === true && entry.client.send(message);
  }

  input(agentId: string, data: string, paste?: PastePart): boolean {
    const entry = this.find(agentId);
    if (!entry || data.length === 0 || data.length > LOCAL_INPUT_MAX) return false;
    return entry.client.send(paste === undefined ? { type: "input", data } : { type: "input", data, paste });
  }

  /** O dono rolou ou clicou no painel (#170). Só vai à ponte que anuncia `canMouse`: a antiga fecharia o canal. */
  mouse(agentId: string, mouse: TerminalMouse): boolean {
    const entry = this.find(agentId);
    return entry?.client.info.canMouse === true && entry.client.send({ type: "mouse", mouse });
  }

  closeAll(): void {
    this.closedAll = true;
    this.prs?.close();
    for (const entry of this.entries.values()) {
      entry.client.onMessage = null;
      entry.client.onClose = null;
      entry.client.close();
    }
    this.entries.clear();
  }

  private get prefix(): string {
    return this.deps.prefix ?? CHANNEL_PREFIX;
  }

  private pathOf(channelId: string): string {
    return channelPath(channelId, process.platform, this.deps.dir, this.prefix);
  }

  /** Fora do Windows, só vale a pasta que é deste usuário e que ninguém mais escreve (o /proc é legível por todos). */
  /**
   * Por que uma entrega pode ter falhado sem ser culpa do agente (#19): o app está saindo, ou a pasta dos canais não é segura.
   * null: nada disso, e o motivo está na janela do agente.
   */
  async deliveryBlocker(): Promise<"closing" | "unsafe" | null> {
    if (this.closedAll) return "closing";
    return (await this.dirState()) === "unsafe" ? "unsafe" : null;
  }

  private async dirState(): Promise<"ok" | "missing" | "unsafe"> {
    if (isWindows()) return "ok";
    try {
      const stat = await lstat(this.deps.dir);
      if (stat.isDirectory() && !stat.isSymbolicLink() && stat.uid === process.getuid?.() && (stat.mode & 0o022) === 0) return "ok";
      this.deps.log(`a pasta de canais ${this.deps.dir} não é só deste usuário; não vou conectar aos agentes`);
      return "unsafe";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
      this.deps.log(`não consegui conferir a pasta de canais: ${errorMessage(error)}`);
      return "unsafe";
    }
  }

  /**
   * Conta as faltas de cada registro nesta listagem e devolve os que faltaram em GONE_AFTER_SCANS buscas seguidas. Canal
   * visto zera a contagem; uma busca que não começou sozinha (`counts` falso) não soma falta nenhuma.
   */
  private countMissing(records: readonly AgentRecord[], present: ReadonlySet<string>, counts: boolean): string[] {
    const missing = new Map<string, number>();
    const gone: string[] = [];
    for (const { channelId } of records) {
      if (present.has(channelId)) continue;
      const count = (this.missing.get(channelId) ?? 0) + (counts ? 1 : 0);
      if (count >= GONE_AFTER_SCANS) gone.push(channelId);
      else if (count > 0) missing.set(channelId, count);
    }
    this.missing = missing;
    return gone;
  }

  /** Duas buscas ao mesmo tempo: a segunda espera a conexão da primeira, ou devolveria a lista sem o agente. */
  private adopt(record: AgentRecord): Promise<void> {
    const { channelId } = record;
    let adopting = this.adopting.get(channelId);
    if (!adopting) {
      adopting = this.connectTo(record).finally(() => this.adopting.delete(channelId));
      this.adopting.set(channelId, adopting);
    }
    return adopting;
  }

  private async connectTo(record: AgentRecord): Promise<void> {
    const { channelId } = record;
    if (this.entries.has(channelId) || this.connecting.has(channelId)) return;
    this.connecting.add(channelId);
    try {
      const owner = (await this.deps.owner?.(this.pathOf(channelId))) ?? "mine";
      if (owner === "busy" || owner === "missing") return; // o próximo scan tenta de novo
      if (owner === "other") {
        // Outro usuário do Windows serve um pipe com o nome do agente registrado: nunca é adotado, e o registro sai.
        this.deps.records.remove([channelId]);
        this.deps.log(`o canal ${channelId} é servido por outro usuário do Windows; ignorado`);
        return;
      }
      const client = await AgentChannelClient.connect(this.pathOf(channelId));
      if (this.closedAll || this.entries.has(channelId)) {
        client.close();
        return;
      }
      const { info } = client;
      if (info.agentId !== record.agentId || info.office !== record.office) {
        // Não é o agente que este app abriu (outro programa ocupou o nome depois que ele terminou): o registro sai.
        client.close();
        this.deps.records.remove([channelId]);
        this.deps.log(`o canal ${channelId} não é do agente registrado (${record.agentId}); ignorado`);
        return;
      }
      this.register(channelId, client, record);
    } catch (error) {
      // Outra versão do WorkForces: o agente segue na janela dele, mas este app não o acompanha; o registro sai.
      if (error instanceof ProtocolRefused) {
        this.deps.records.remove([channelId]);
        this.deps.log(
          `o agente ${record.agentId} é de outra versão do WorkForces (canal na versão ${error.protocol}, este app usa a ${LOCAL_PROTOCOL_VERSION}); ele continua na janela dele, mas este app não o acompanha`,
        );
      }
      // Recusou ou demorou: o agente pode estar ocupado. Ignora; o próximo scan tenta de novo.
    } finally {
      this.connecting.delete(channelId);
    }
  }

  private sendStart(client: AgentChannelClient, start: LocalStart, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const finish = (ok: boolean) => {
        clearTimeout(timer);
        client.onMessage = null;
        client.onClose = null;
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      client.onClose = () => finish(false);
      client.onMessage = (message) => {
        if (message.type === "info" && message.office === start.server) finish(true);
      };
      if (client.info.office === start.server) return finish(true);
      if (!client.send(start)) finish(false);
    });
  }

  private register(channelId: string, client: AgentChannelClient, record: AgentRecord): void {
    this.entries.get(channelId)?.client.close();
    const entry: Entry = { client, record, state: client.info.state, watched: false, attention: client.info.attention ?? null, quotaWaiters: [], guest: null };
    this.entries.set(channelId, entry);
    this.deps.onState?.(client.info.agentId, client.info.label ?? "", record.folder ?? "", client.info.state === "working" ? "working" : "idle", ownerOf(record));
    if (record.folder !== undefined) this.prs?.add(client.info.agentId, record.folder);
    client.onMessage = (message) => this.handle(entry, message);
    // O `closeAll` (sair do app) tira este aviso antes de fechar: os registros ficam para o próximo início.
    client.onClose = () => {
      for (const waiter of entry.quotaWaiters.splice(0)) waiter(null);
      if (this.entries.get(channelId) !== entry) return;
      this.entries.delete(channelId);
      this.prs?.remove(client.info.agentId);
      // O nome do canal ficou livre: outro usuário do Windows poderia ocupá-lo antes da próxima busca.
      this.deps.records.remove([channelId]);
      this.deps.log(`o agente ${client.info.label ?? channelId} fechou o canal`);
      this.deps.onState?.(client.info.agentId, client.info.label ?? "", record.folder ?? "", "closed", ownerOf(record));
      this.deps.emit({ type: "changed" });
    };
    // Já lida quando o dono passar o mouse no robô (#92).
    if (client.info.ai !== undefined && client.info.ai !== "claude") void this.quotaOf(entry);
  }

  /** Terminou uma tarefa: é a hora em que um PR costuma ter nascido (#120). */
  private changeState(entry: Entry, state: AgentState): void {
    if (entry.state === "working" && state !== "working") this.prs?.refresh(entry.client.info.agentId);
    entry.state = state;
  }

  private used(entry: Entry, { userId, name }: AgentUser): void {
    const guest = entry.guest?.userId === userId ? entry.guest : null;
    this.deps.onUse?.(entry.client.info.agentId, { userId, name: name || guest?.name || `#${userId}`, ...(guest?.appearance ? { appearance: guest.appearance } : {}) });
  }

  private handle(entry: Entry, message: AgentToApp): void {
    const agentId = entry.client.info.agentId;
    switch (message.type) {
      case "frame": {
        if (!entry.watched) return;
        const { type: _type, ...frame } = message;
        this.deps.emit({ type: "frame", agentId, frame });
        return;
      }
      case "status":
        this.changeState(entry, message.state);
        this.deps.onState?.(agentId, entry.client.info.label ?? "", entry.record.folder ?? "", message.state === "working" ? "working" : "idle", ownerOf(entry.record));
        this.deps.emit({ type: "status", agentId, state: message.state });
        return;
      case "info":
        this.changeState(entry, message.state);
        this.deps.onState?.(agentId, entry.client.info.label ?? "", entry.record.folder ?? "", message.state === "working" ? "working" : "idle", ownerOf(entry.record));
        if (message.attention !== undefined && message.attention !== entry.attention) {
          entry.attention = message.attention;
          this.deps.emit({ type: "attention", agentId, kind: message.attention });
        }
        // Este `info` sai a cada poucas teclas do colega, só para dizer isto: a lista não mudou.
        if (message.usedBy) this.used(entry, message.usedBy);
        else this.deps.emit({ type: "changed" });
        return;
      case "quota":
        for (const waiter of entry.quotaWaiters.splice(0)) waiter({ quota: message.quota, pending: message.pending });
        return;
      case "attention":
        if (message.kind === entry.attention) return;
        entry.attention = message.kind;
        this.deps.emit({ type: "attention", agentId, kind: message.kind });
        return;
    }
  }

  private find(agentId: string): Entry | undefined {
    for (const entry of this.entries.values()) if (entry.client.info.agentId === agentId) return entry;
    return undefined;
  }

  private snapshot(): string {
    return JSON.stringify(
      [...this.entries.entries()].map(([id, { client, state }]) => [id, client.info.agentId, client.info.label, client.info.office, state]),
    );
  }
}
