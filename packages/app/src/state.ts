import type { AddressChange, AppRoute, CurrentOffice, OfficeSummary } from "@workforces/protocol";
import { parseOfficeAddress } from "./links.js";
import type { OfficeStore } from "./offices/store.js";
import { tr } from "./i18n.js";

const MISSING = (): string => tr("app.state.missing");

export interface ForwardTarget {
  url: string;
  session: string | null;
  /** A âncora do escritório (certificado confiável); null: vale a confiança do sistema. */
  anchor: string | null;
  /** Só no escritório deste computador: a senha dele, que vai no `/api/join` quando a página não a manda (#46). */
  officePassword?: string | null;
}

/** O que uma resposta do escritório mudou na sessão: `session` null = logout. */
export interface AuthChange {
  session: string | null;
  userName: string | null;
}

/** O escritório aberto agora. Só na memória: o que vale para o próximo início está no `OfficeStore`. */
interface OpenOffice {
  url: string;
  officeId: string | null;
  userName: string | null;
  session: string | null;
  bridgeToken: string | null;
  /** O pino do convite e a âncora conferida por ele (os dois nulos ou os dois preenchidos). */
  pin: string | null;
  anchor: string | null;
  sessionExpired: boolean;
  /** Este endereço já estava salvo com outro pino: a tela de entrar avisa (#42). */
  certificateChanged?: boolean;
  /** Pendente de um endereço já salvo com o mesmo pino e uma conta (#70). */
  knownAccount?: boolean;
}

/** Qual escritório está aberto e para onde a página vai; o processo principal consulta e atualiza. */
export class AppState {
  private open_: OpenOffice | null = null;

  /** `hostedPin`: o pino do escritório deste computador (null: não há); a entrada com ele é a do anfitrião. */
  constructor(
    private readonly store: OfficeStore,
    private readonly hostedPin: () => string | null = () => null,
  ) {}

  /**
   * Primeira tela: o último escritório com sessão, ou a tela inicial (com o aviso do perfil ilegível, se houver).
   * O escritório deste computador nunca abre sozinho: ele começa desligado, e a tela inicial tem o "Ligar e entrar".
   */
  startup(): AppRoute {
    const last = this.store.lastUsed();
    const hosted = this.hostedPin();
    if (last && last.session !== null && (hosted === null || last.pin !== hosted)) {
      this.open_ = { url: last.url, officeId: last.id, userName: last.userName, session: last.session, bridgeToken: last.bridgeToken, pin: last.pin, anchor: last.anchor, sessionExpired: false };
      return { page: "office" };
    }
    const problem = this.store.problem;
    return problem === null ? { page: "launcher" } : { page: "launcher", notice: problem };
  }

  /** O escritório deste computador já tem conta, mas não há entrada salva: a pessoa entra pelo login, já confiando na âncora. */
  openPending(url: string, pin: string, anchor: string): AppRoute {
    this.open_ = { url, officeId: null, userName: null, session: null, bridgeToken: null, pin, anchor, sessionExpired: false };
    return { page: "login" };
  }

  /**
   * "Entrar num escritório": o endereço vira um escritório pendente, já com o certificado confiado na primeira conexão
   * (`trustOnFirstUse`), e a pessoa entra pela tela de entrar. Um endereço salvo com outro pino é outro escritório: o
   * pendente nasce sem sessão e com o aviso, e a entrada antiga fica como está (#42).
   */
  add(address: string, tls: { pin: string | null; anchor: string | null } = { pin: null, anchor: null }): AppRoute {
    const parsed = parseOfficeAddress(address);
    if ("error" in parsed) return { page: "launcher", notice: parsed.error };
    // Qualquer pino diferente do salvo conta, inclusive um certificado próprio onde antes valia um certificado comum.
    const certificateChanged = this.store.list().some((entry) => entry.url === parsed.url && entry.pin !== tls.pin);
    const knownAccount = this.store.list().some((entry) => entry.url === parsed.url && entry.pin === tls.pin && entry.userName !== null);
    this.open_ = { url: parsed.url, officeId: null, userName: null, session: null, bridgeToken: null, pin: tls.pin, anchor: tls.anchor, sessionExpired: false, certificateChanged, knownAccount };
    return { page: "login" };
  }

  open(id: string): AppRoute {
    const entry = this.store.get(id);
    if (!entry) return { page: "launcher", notice: MISSING() };
    this.open_ = { url: entry.url, officeId: entry.id, userName: entry.userName, session: entry.session, bridgeToken: entry.bridgeToken, pin: entry.pin, anchor: entry.anchor, sessionExpired: false };
    this.store.markUsed(id);
    return entry.session !== null ? { page: "office" } : { page: "login" };
  }

  forget(id: string): void {
    // Fecha antes: se a gravação falhar, o aberto não fica apontando para um escritório esquecido.
    if (this.open_?.officeId === id) this.open_ = null;
    this.store.forget(id);
  }

  /** O escritório deste computador foi apagado (#164): some com as contas dele e o fecha, salvo ou ainda na tela de entrar. O pino vem de fora: apagado, ele não é mais o do anfitrião. */
  forgetHosted(pin: string): void {
    if (this.open_?.pin === pin) this.open_ = null;
    this.store.forgetPin(pin);
  }

  /**
   * Troca o endereço de um escritório salvo; se era o aberto, fecha: ele aponta para o endereço antigo. Só com pino e
   * https: é o pino que garante que o endereço novo é o mesmo escritório, e a sessão e o token da ponte vão junto.
   */
  changeAddress(id: string, address: string): AddressChange {
    const entry = this.store.get(id);
    if (!entry) return { ok: false, error: MISSING() };
    if (entry.pin === null) return { ok: false, error: tr("app.state.noPin") };
    const parsed = parseOfficeAddress(address);
    if ("error" in parsed) return { ok: false, error: parsed.error };
    if (new URL(parsed.url).protocol !== "https:") return { ok: false, error: tr("app.state.httpsOnly") };
    const result = this.store.setUrl(id, parsed.url);
    if (result === "missing") return { ok: false, error: MISSING() };
    if (result === "duplicate") return { ok: false, error: tr("app.state.duplicate") };
    if (this.open_?.officeId === id) this.open_ = null;
    return { ok: true };
  }

  /** Fecha o escritório aberto (a página volta à tela inicial). */
  close(): void {
    this.open_ = null;
  }

  list(): OfficeSummary[] {
    const hostedPin = this.hostedPin();
    const lastId = this.store.lastUsed()?.id ?? null;
    const entries = this.store.list();
    // Mesmo endereço, nome e conta com pinos diferentes são escritórios diferentes que a tela mostraria iguais (#17).
    const twin = (entry: (typeof entries)[number]) =>
      entries.some((other) => other.id !== entry.id && other.url === entry.url && other.name === entry.name && other.userName === entry.userName && other.pin !== entry.pin);
    return entries.map((entry) => ({
      id: entry.id,
      url: entry.url,
      host: new URL(entry.url).host,
      name: entry.name,
      userName: entry.userName,
      loggedIn: entry.session !== null,
      hosted: hostedPin !== null && entry.pin === hostedPin,
      pinned: entry.pin !== null,
      lastUsed: entry.id === lastId,
      ...(twin(entry) ? { pinHint: entry.pin === null ? "—" : entry.pin.slice(0, 8) } : {}),
    }));
  }

  /** A entrada é do escritório deste computador (tem o pino do anfitrião)? */
  isHosted(officeId: string): boolean {
    const hostedPin = this.hostedPin();
    return hostedPin !== null && this.store.get(officeId)?.pin === hostedPin;
  }

  /** A entrada do escritório deste computador (a com sessão, se houver mais de uma conta), ou null. */
  findHosted(): string | null {
    const hostedPin = this.hostedPin();
    if (hostedPin === null) return null;
    const entries = this.store.list().filter((entry) => entry.pin === hostedPin);
    return (entries.find((entry) => entry.session !== null) ?? entries[0])?.id ?? null;
  }

  current(): CurrentOffice | null {
    const open = this.open_;
    if (!open) return null;
    return {
      id: open.officeId,
      url: open.url,
      host: new URL(open.url).host,
      name: open.officeId !== null ? (this.store.get(open.officeId)?.name ?? null) : null,
      userName: open.userName,
      loggedIn: open.session !== null,
      sessionExpired: open.sessionExpired,
      certificateChanged: open.certificateChanged ?? false,
      hosted: this.openIsHosted(),
      knownAccount: open.knownAccount ?? false,
    };
  }

  /** O escritório aberto (salvo ou ainda na tela de entrar) é o deste computador: tem o pino do anfitrião. */
  openIsHosted(): boolean {
    const hostedPin = this.hostedPin();
    return this.open_ !== null && hostedPin !== null && this.open_.pin === hostedPin;
  }

  /** Para onde as requisições da página vão, e com qual sessão. */
  target(): ForwardTarget | null {
    return this.open_ ? { url: this.open_.url, session: this.open_.session, anchor: this.open_.anchor } : null;
  }

  /** O escritório aberto e já salvo, com a conta e o token da ponte; é por onde o app abre e lista os agentes. Sem nome de conta, null. */
  agentOffice(): { id: string; url: string; userName: string; session: string | null; bridgeToken: string | null; anchor: string | null; pin: string | null; urls: string[] } | null {
    const open = this.open_;
    if (!open || open.officeId === null || open.userName === null) return null;
    // `urls`: o endereço de agora e os de antes de um "Trocar endereço": os agentes abertos neles continuam aparecendo (#17).
    const urls = [open.url, ...(this.store.get(open.officeId)?.formerUrls ?? [])];
    return { id: open.officeId, url: open.url, userName: open.userName, session: open.session, bridgeToken: open.bridgeToken, anchor: open.anchor, pin: open.pin, urls };
  }

  /**
   * A conta do escritório aberto trocou de nome (#49): a memória e a entrada salva passam a lembrar o novo. Devolve o nome de
   * antes e os endereços do escritório (para as chaves dos agentes); null sem escritório salvo aberto ou sem nome antes.
   */
  renameCurrent(userName: string): { officeId: string; from: string; urls: string[] } | null {
    const office = this.agentOffice();
    if (!office || !this.open_) return null;
    this.open_ = { ...this.open_, userName };
    this.store.rename(office.id, userName);
    return { officeId: office.id, from: office.userName, urls: office.urls };
  }

  /** Para o teste de rede de um escritório da lista: o endereço, a âncora que ele exige e a sessão guardada (lotação, #70). */
  reachTarget(id: string): { url: string; anchor: string | null; session: string | null } | null {
    const entry = this.store.get(id);
    return entry ? { url: entry.url, anchor: entry.anchor, session: entry.session } : null;
  }

  /**
   * A entrada do anfitrião aponta para 127.0.0.1 na porta do escritório deste computador: se a porta mudou (o "Usar outra
   * porta"), a entrada passa para o endereço de agora, com a mesma conta e pino. Compara com a própria entrada, e não com a
   * porta de antes de ligar: uma troca que gravou a porta e falhou ao ligar também é alcançada no próximo ligar que der certo.
   * Devolve o erro da troca, ou null.
   */
  followHostedUrl(localUrl: string): string | null {
    const hosted = this.findHosted();
    const entry = hosted === null ? undefined : this.store.get(hosted);
    if (!entry || entry.url === localUrl) return null;
    const change = this.changeAddress(entry.id, localUrl);
    return change.ok ? null : change.error;
  }

  /** Guarda o nome que um escritório salvo informou ao responder. */
  saveName(officeId: string, name: string | null): void {
    this.store.setName(officeId, name);
  }

  /** Guarda o token da ponte de um escritório, pelo id: o aberto pode ter mudado enquanto o token era criado. */
  saveBridgeToken(officeId: string, token: string): void {
    const open = this.open_;
    if (open?.officeId === officeId) open.bridgeToken = token;
    this.store.setBridgeToken(officeId, token);
  }

  /** Uma resposta do escritório trouxe ou apagou a sessão (login, cadastro, logout). */
  applyAuth(change: AuthChange): void {
    const open = this.open_;
    if (!open) return;
    if (change.session !== null) {
      const userName = change.userName ?? open.userName;
      if (userName === null) {
        // Sem nome não há como identificar a entrada: a sessão vale só até fechar o app.
        open.session = change.session;
        return;
      }
      // A sessão que o servidor acabou de dar fica na memória mesmo que a gravação falhe.
      open.session = change.session;
      open.sessionExpired = false;
      let saved: ReturnType<OfficeStore["saveLogin"]>;
      try {
        saved = this.store.saveLogin(open.url, userName, change.session, { pin: open.pin, anchor: open.anchor });
      } catch (error) {
        // A gravação falhou, mas a entrada já existe na memória do perfil: o escritório aberto passa a apontar para ela, e um
        // logout ou 401 depois limpa a sessão lá também, em vez de ela voltar no próximo arquivo gravado (#19).
        const entry = this.store.list().find((candidate) => candidate.url === open.url && candidate.userName === userName && candidate.pin === open.pin);
        if (entry) this.open_ = { ...open, officeId: entry.id, userName, bridgeToken: entry.bridgeToken };
        throw error;
      }
      this.open_ = { url: saved.url, officeId: saved.id, userName: saved.userName, session: change.session, bridgeToken: saved.bridgeToken, pin: saved.pin, anchor: saved.anchor, sessionExpired: false };
      return;
    }
    open.session = null;
    if (open.officeId !== null) this.store.setSession(open.officeId, null);
  }

  /** O servidor recusou a sessão guardada (401): apaga e faz o login avisar. Sem `expired` (expulsa ou banida, #71), só apaga. */
  unauthorized(expired = true): void {
    const open = this.open_;
    if (!open || open.session === null) return;
    open.session = null;
    open.sessionExpired = expired;
    if (open.officeId !== null) this.store.setSession(open.officeId, null);
  }
}
