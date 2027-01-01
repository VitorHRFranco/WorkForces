import type { CiEnd, GhState, LocalPullRequest, PrActionResult } from "./pull-request.js";
import type { QuotaAnswer } from "./quota.js";
import type { AiId } from "./ai.js";
import type { Lang } from "./i18n/index.js";
import type { Appearance } from "./appearance.js";
import type { DeskStyle } from "./desk-style.js";
import type { RobotStyle } from "./robot-style.js";
import type { AgentState } from "./bridge.js";
import type { FrameBody } from "./frame.js";
import type { TerminalMouse } from "./mouse.js";
import type { HostConfigResult, HostSettingsInput, HostStatus } from "./host.js";
import type { AgentAttention, PastePart } from "./local.js";
import type { Occupancy } from "./http.js";
import type { VoicePrefs } from "./voice.js";

/** Um escritório salvo no app. */
export interface OfficeSummary {
  id: string;
  /** Origem do servidor (https://…, ou http:// só em localhost). */
  url: string;
  host: string;
  /** O nome que o escritório informou da última vez que respondeu; null sem nome. */
  name: string | null;
  userName: string | null;
  loggedIn: boolean;
  /** É o escritório deste computador (o pino é o dele): a tela inicial o mostra em "Neste computador". */
  hosted: boolean;
  /** Tem pino (não é segredo): só assim o app aceita trocar o endereço, porque o pino prova que é o mesmo escritório. */
  pinned: boolean;
  /** É o último escritório usado (o "Continuar" da tela inicial). */
  lastUsed: boolean;
  /**
   * Só quando outra entrada tem o mesmo endereço, nome e conta, mas outro certificado: o começo do pino, para a tela
   * diferenciar as duas (#17). O pino não é segredo.
   */
  pinHint?: string;
}

/**
 * Um escritório salvo respondeu? E o nome que ele informou (null: sem nome, ou não respondeu), e a lotação (#70; null:
 * escritório antigo, fora do ar ou resposta incoerente).
 */
export type OfficeReach = { up: boolean; name: string | null; occupancy: Occupancy | null };

/** O escritório aberto agora; `id` é null até a conta ser criada ou o login ser feito. */
export interface CurrentOffice {
  id: string | null;
  url: string;
  host: string;
  name: string | null;
  userName: string | null;
  loggedIn: boolean;
  /** O servidor recusou a sessão guardada: a tela de login avisa. */
  sessionExpired: boolean;
  /** Este endereço já está salvo com outro certificado: é outro escritório (ou o certificado mudou); a tela avisa antes da senha. */
  certificateChanged: boolean;
  /** É o escritório deste computador: o app manda a senha do escritório sozinho, e a tela de entrar não a pede. */
  hosted: boolean;
  /**
   * Ainda sem conta aberta, mas este endereço já está salvo com o mesmo certificado e uma conta (entrar de novo por IP e
   * porta): a tela de entrar não bloqueia com "Escritório cheio" (#70).
   */
  knownAccount?: boolean;
}

/** Para onde a página vai. */
export type AppRoute = { page: "launcher"; notice?: string } | { page: "login" } | { page: "office" };

/** Por que o app não abriu o agente (a página mostra o texto em português). */
export type SpawnError =
  | "no-office"
  | "office-down"
  | "unknown-alias"
  | "folder-missing"
  | "rate-limited"
  | "too-many-agents"
  | "no-terminal"
  | "no-linux-terminal"
  | "no-node"
  | "no-claude"
  | "no-codex"
  | "no-gemini"
  | "spawn-failed"
  | "no-answer"
  | "channel-unsafe"
  | "unsupported";

export type SpawnOutcome = { ok: true } | { ok: false; error: SpawnError };

/** Quais IAs estão instaladas neste computador. */
export type InstalledAis = Record<AiId, boolean>;

/** Uma pasta liberada para "Chamar agente" (o `path` fica no computador; a página só vê o que o app mostra). */
export interface FolderInfo {
  alias: string;
  path: string;
  exists: boolean;
}

/**
 * O resultado do "Chamar agente" pelo seletor de pastas (spec 12): o agente abriu (com o apelido da pasta), a pessoa cancelou o
 * seletor, o agente não abriu, ou a pasta foi recusada. O caminho nunca vem para a página.
 */
export type PickOutcome = { status: "opened"; alias: string } | { status: "cancelled" } | { status: "error"; error: SpawnError } | { status: "folder-error"; message: string };

/** O resultado de trocar o endereço de um escritório salvo. */
export type AddressChange = { ok: true } | { ok: false; error: string };

export type SocketEvent = { type: "open" } | { type: "message"; data: string } | { type: "close"; code: number };

/** A conexão da voz (#89): os pacotes são binários (`encodeVoiceUp`, `parseVoiceDown`). */
export type VoiceSocketEvent = { type: "open" } | { type: "packet"; data: Uint8Array } | { type: "close" };

/** Uma conexão a mais com o escritório. "behind": houve descarte e a fila já esvaziou; a página recomeça (#118). */
export type SideSocketEvent = VoiceSocketEvent | { type: "behind" };

/** Algo que dá para mostrar aos outros (#118). `thumbnail`: um `data:`, ou vazio. */
export interface ScreenSource {
  id: string;
  kind: "window" | "screen";
  name: string;
  thumbnail: string;
}

/** Ligar e o volume (de 0 a 1) neste computador: dos sons de interface (#65) ou da música do lounge (#125). */
export interface SoundPrefs {
  on: boolean;
  volume: number;
}

/** A versão nova que o app achou, para a barra do topo (#167). */
export interface UpdateStatus {
  version: string;
  /**
   * downloading: achada, e baixando; ready: no disco, esperando o clique; restarting: fechando para instalar;
   * downloadFailed e restartFailed: não deu certo.
   */
  step: "downloading" | "ready" | "restarting" | "downloadFailed" | "restartFailed";
  /** De 0 a 100, inteiro: quanto já baixou. */
  percent: number;
}

/** O `window.workforces` do preload: tudo o que a página pede ao processo principal. */
export interface AppBridge {
  startup(): Promise<AppRoute>;
  onRoute(listener: (route: AppRoute) => void): () => void;
  offices: {
    list(): Promise<OfficeSummary[]>;
    reachable(id: string): Promise<OfficeReach>;
    open(id: string): Promise<AppRoute>;
    add(address: string): Promise<AppRoute>;
    forget(id: string): Promise<void>;
    changeAddress(id: string, address: string): Promise<AddressChange>;
    current(): Promise<CurrentOffice | null>;
  };
  /** O escritório deste computador. */
  host: {
    status(): Promise<HostStatus>;
    configure(input: HostSettingsInput): Promise<HostConfigResult>;
    /** Liga, se preciso, e abre o escritório como o anfitrião. */
    enter(): Promise<AppRoute>;
    stop(): Promise<HostStatus>;
    /** A porta salva está ocupada: escolhe a seguinte livre, grava, liga e abre o escritório como o anfitrião. */
    useAnotherPort(): Promise<AppRoute>;
    /** Desliga e apaga o escritório deste computador (#164): as contas, as mesas, a decoração e o resto não voltam. */
    remove(): Promise<HostConfigResult>;
    onStatus(listener: (status: HostStatus) => void): () => void;
  };
  socket: {
    open(id: number): void;
    send(id: number, text: string): void;
    close(id: number, code: number): void;
    onEvent(listener: (id: number, event: SocketEvent) => void): () => void;
  };
  /** A voz (#89): uma segunda conexão com o mesmo escritório, para a tela dos agentes não atrasar a conversa. */
  voice: {
    open(id: number): void;
    send(id: number, packet: Uint8Array): void;
    close(id: number): void;
    onEvent(listener: (id: number, event: VoiceSocketEvent) => void): () => void;
    /** Abre a tela do sistema que libera o microfone; só existe no Windows. */
    openMicSettings?: () => void;
  };
  /** A tela compartilhada (#118). A captura só passa para o que a pessoa escolheu, e a faixa é do processo principal. */
  screen: {
    /** "system": o sistema é quem pergunta o que mostrar (Wayland), e não há lista. */
    picker(): Promise<"list" | "system">;
    sources(): Promise<ScreenSource[]>;
    /** Este computador sabe capturar o próprio som, sem o do app? Só o Windows. */
    hasSound(): Promise<boolean>;
    /** Libera uma captura, uma vez, por alguns segundos, com ou sem o som do computador; `id` null: o sistema pergunta. False: a fonte não existe mais. */
    choose(id: string | null, sound: boolean): Promise<boolean>;
    /** Quantas pessoas veem, para a faixa; null: a captura acabou. */
    sharing(viewers: number | null): void;
    /** O envio já foi cortado, e a página solta a captura. `byPerson`: foi o "Parar" da faixa, e não o escritório que fechou. */
    onStop(listener: (byPerson: boolean) => void): () => void;
    /** O app está no monitor que você mostra inteiro: a cópia da sua tela viraria um espelho infinito. Vem antes de cada captura, e quando a janela muda de monitor. */
    onMirror(listener: (mirror: boolean) => void): () => void;
    open(id: number): void;
    send(id: number, packet: Uint8Array): void;
    close(id: number): void;
    onEvent(listener: (id: number, event: SideSocketEvent) => void): () => void;
  };
  /** Atualização automática: a versão nova que o app achou, do download ao reinício. */
  update: {
    status(): Promise<UpdateStatus | null>;
    onStatus(listener: (status: UpdateStatus) => void): () => void;
    /** O clique no botão da barra: instala e reabre, ou tenta baixar de novo. */
    install(): Promise<void>;
    /** A pessoa mexeu num menu: vale uma verificação, se a última já faz tempo. */
    check(): void;
  };
  /** As novidades da versão (#137), com o texto em `NEWS`. */
  news: {
    /** O que falta ver: as versões depois de `since`, até `current`. Null: nada. Vem antes do `startup`, que já abre o último escritório. */
    pending(): Promise<{ since: string; current: string } | null>;
    /** A pessoa fechou as novidades: não aparecem de novo nesta versão. */
    seen(): Promise<void>;
  };
  /** Pede atenção ao sistema com a janela fora de foco (ex.: menção no chat, #61). */
  attention: {
    request(): void;
    /** Modo Ocupado (#106): enquanto vale, nada pisca nem vira notificação, nem o aviso dos agentes. */
    setBusy(busy: boolean): void;
    /**
     * Alguém cutucou você (#107): com a janela fora de foco, pisca na barra de tarefas, notifica e devolve true. False
     * com a janela em foco: a página mostra o aviso. Só o app decide, para um cutucão nunca se perder entre os dois.
     */
    nudge(name: string): Promise<boolean>;
    /** Alguém convidou você para uma reunião (#122): como o `nudge`. */
    meeting(name: string): Promise<boolean>;
    /** Alguém bateu na porta da sua reunião (#123): como o `nudge`. */
    knock(name: string): Promise<boolean>;
    /** Aviso de reunião marcada (#124): com a janela fora de foco, pisca, notifica com o assunto e devolve true. */
    schedule(alert: { kind: "soon" | "now" | "cancelled"; title: string; name?: string; minutes?: number }): Promise<boolean>;
    /** O tempo do foco acabou (#177): com a janela fora de foco, pisca, notifica e devolve true. */
    focusOver(): Promise<boolean>;
  };
  /** A janela do app sumiu da tela (minimizada ou fechada na bandeja) ou voltou (#60). */
  windowState: {
    onHidden(listener: (hidden: boolean) => void): () => void;
    /** A janela ganhou ou perdeu o foco (#118). */
    onFocus(listener: (focused: boolean) => void): () => void;
  };
  /** A aparência do perfil local, a mesma em todos os escritórios; o `set` só grava (mandar ao escritório aberto é com a página). */
  appearance: {
    get(): Promise<Appearance | null>;
    set(appearance: Appearance): Promise<{ ok: true } | { ok: false; error: string }>;
  };
  /** O estilo da mesa do perfil local (#63), o mesmo em todos os escritórios; o `set` só grava (mandar ao escritório aberto é com a página). */
  deskStyle: {
    get(): Promise<DeskStyle | null>;
    set(style: DeskStyle): Promise<{ ok: true } | { ok: false; error: string }>;
  };
  /** O estilo do robô do perfil local (#75), o mesmo em todos os escritórios; o `set` só grava (mandar ao escritório aberto é com a página). */
  robotStyle: {
    get(): Promise<RobotStyle | null>;
    set(style: RobotStyle): Promise<{ ok: true } | { ok: false; error: string }>;
  };
  /** O nome do perfil local, o mesmo em todos os escritórios: é o nome da conta em cada um. O `set` só grava. */
  name: {
    get(): Promise<string | null>;
    set(name: string): Promise<{ ok: true } | { ok: false; error: string }>;
  };
  /** O idioma do app (#39): a escolha vale para o app inteiro (a página, a bandeja, as mensagens do processo principal). */
  language: {
    get(): Promise<Lang>;
    set(lang: Lang): Promise<Lang>;
    onChanged(listener: (lang: Lang) => void): () => void;
  };
  agents: {
    spawn(alias: string): Promise<SpawnOutcome>;
    /** Abre o seletor de pastas do sistema, registra a pasta escolhida e abre nela um agente da IA pedida. */
    pickAndSpawn(ai: AiId): Promise<PickOutcome>;
    /** Procura agora quais IAs este computador tem instaladas. */
    installed(): Promise<InstalledAis>;
    list(): Promise<LocalAgentInfo[]>;
    watch(agentId: string): void;
    /** O dono viu o aviso do agente (#72): apaga no app e na ponte. */
    seen(agentId: string): void;
    unwatch(agentId: string): void;
    /** `paste`: esta mensagem é (parte de) uma colagem, para a ponte pôr as marcas do bracketed paste (#19). */
    input(agentId: string, data: string, paste?: PastePart): void;
    /** Rolar ou clicar no terminal do agente (#170); uma ponte antiga não recebe. */
    mouse(agentId: string, mouse: TerminalMouse): void;
    /** Deixa um colega digitar neste agente, ou tira (null) (#73). `name` só vai ao log da ponte. */
    /** A aparência fica só aqui, para o histórico de quem usou (#172). */
    share?(agentId: string, userId: number | null, name?: string, appearance?: unknown): void;
    /** Muda o nome do agente no escritório e em "Meus agentes" (#83). False: o agente não está mais aqui, ou a ponte é antiga. */
    rename(agentId: string, label: string): Promise<boolean>;
    /** A cota da IA deste agente (#92), só para o dono. Null: o agente não está neste computador, ou a ponte dele não sabe ler. */
    quota(agentId: string): Promise<QuotaAnswer | null>;
    /** Encerra o agente: a IA para e a janela dele fecha (#83). False como no `rename`. */
    stop(agentId: string): Promise<boolean>;
    /** Sem o `gh` pronto, nenhum PR é lido (#120). */
    ghState(): Promise<GhState>;
    /** Junta o PR do agente (#120) pelo `gh` da pessoa. Só o PR e o commit que ela viu: senão, "changed". */
    mergePr(agentId: string, pr: Pick<LocalPullRequest, "url" | "head">): Promise<PrActionResult>;
    /** Aprova o PR do agente de um colega (#120), pelo `gh` de quem aprova. */
    approvePr(url: string): Promise<PrActionResult>;
    onEvent(listener: (event: LocalAgentEvent) => void): () => void;
  };
  /** Preferências deste computador (#72, #65): valem na hora, sem o "Concluir" do Personalizar. */
  prefs: {
    /** Avisos dos agentes: o "!" no robô e a notificação do sistema; ligado por padrão. */
    agentAlerts: { get(): Promise<boolean>; set(on: boolean): Promise<void> };
    /** Mostrar aos colegas os PRs dos seus agentes (#120): desligado por padrão, o nome do repositório pode ser privado. */
    sharePrs: { get(): Promise<boolean>; set(on: boolean): Promise<void> };
    /**
     * Mostrar no perfil do Discord que a pessoa está no WorkForces, sem nomes (#161): desligado por padrão. `ask`: é hora de
     * perguntar? Só com um Discord aberto e se ela nunca escolheu; quem mostra a pergunta grava o "não" na hora.
     */
    discord: { get(): Promise<boolean>; set(on: boolean): Promise<void>; ask(): Promise<boolean> };
    /** Animações da interface (#81): ligadas por padrão; independem do "reduzir movimento" do sistema. */
    animations: { get(): Promise<boolean>; set(on: boolean): Promise<void> };
    /** Aceleração por GPU do app inteiro (#94): ligada por padrão; a mudança vale na próxima abertura. */
    gpu: { get(): Promise<boolean>; set(on: boolean): Promise<void> };
    /** O zoom do escritório (#138): de 1 a 4, 2 por padrão. */
    zoom: { get(): Promise<number>; set(zoom: number): Promise<void> };
    /** Sons de interface (#65): ligados por padrão, volume de 0 a 1 (padrão 0,5). */
    sounds: { get(): Promise<SoundPrefs>; set(prefs: SoundPrefs): Promise<void> };
    /** A música do lounge (#125): `DEFAULT_MUSIC` por padrão. */
    music: { get(): Promise<SoundPrefs>; set(prefs: SoundPrefs): Promise<void> };
    /** A conversa por voz (#89): apertar para falar com V e headset ligado por padrão. */
    voice: { get(): Promise<VoicePrefs>; set(prefs: VoicePrefs): Promise<void> };
  };
  /** O histórico local dos agentes por dia (#74): fica só neste computador. */
  history: {
    get(day: string): Promise<DayHistory>;
    days(): Promise<string[]>;
    onChange(listener: () => void): () => void;
  };
  /** Junta os logs do app e da ponte num arquivo que o usuário escolhe onde salvar (cancelar não faz nada). */
  diagnostic: { export(): Promise<void> };
  /** Salva a imagem PNG do quadro branco onde o usuário escolher (#119). */
  board?: {
    saveImage(bytes: Uint8Array): Promise<BoardSaveResult>;
  };
  /** Os erros da página vão para o log do app (só de ida; o app limita quantos e de que tamanho). */
  log: { error(message: string): void };
}

/** Resultado de salvar a imagem do quadro branco (#119). */
export type BoardSaveResult = { status: "saved" } | { status: "cancelled" } | { status: "error"; error: string };

/** As linhas que mudaram nos arquivos do projeto enquanto o agente trabalhava (#172). */
export interface HistoryLines {
  added: number;
  removed: number;
  /** Outro agente trabalhava no mesmo projeto: o número é dos dois. */
  together?: true;
}

/** Quem usou o agente do dono (#172), com o nome e a aparência daquele dia. */
export interface HistoryPerson {
  userId: number;
  name: string;
  appearance?: unknown;
}

/** Um intervalo de atividade de um agente local num dia (#74). */
export interface AgentHistoryInterval {
  state: "working" | "idle";
  from: number;
  to: number;
  /** Só nos de trabalho, e só se algo mudou (#172). */
  lines?: HistoryLines;
  by?: HistoryPerson[];
}

/** O que um agente local fez num dia (#74). */
export interface AgentDayHistory {
  agentId: string;
  alias: string;
  folder: string;
  intervals: AgentHistoryInterval[];
}

/** O histórico dos agentes locais de um dia local (AAAA-MM-DD, #74). */
export interface DayHistory {
  day: string;
  agents: AgentDayHistory[];
}

/** Um agente deste computador, como o app o enxerga pelo canal local. */
export interface LocalAgentInfo {
  agentId: string;
  label: string;
  office: string;
  state: AgentState;
  cols: number;
  rows: number;
  /** O aviso de agora (#72): terminou, esperando você, ou nada. */
  attention: AgentAttention;
  /** Qual IA roda nele (#9). */
  ai: AiId;
  /** Quem a ponte deste agente aceita digitando agora (#73); null = ninguém (ou ponte antiga). */
  sharedWith?: number | null;
  /** A ponte deste agente sabe mudar de nome e encerrar (#83); falso numa de versão anterior. */
  canManage: boolean;
  /** O PR aberto do ramo em que ele trabalha (#120); null sem PR, ausente enquanto o app não sabe. */
  pr?: LocalPullRequest | null;
}

export type LocalAgentEvent =
  | { type: "changed" }
  | { type: "frame"; agentId: string; frame: FrameBody }
  | { type: "status"; agentId: string; state: AgentState }
  /** O aviso do agente mudou (#72): o "!" no robô dele. */
  | { type: "attention"; agentId: string; kind: AgentAttention }
  /** O PR do agente ou o CI dele mudou (#120). */
  | { type: "pr"; agentId: string; pr: LocalPullRequest | null }
  /** O CI inteiro do PR do agente acabou (#120). */
  | { type: "ciEnd"; agentId: string; number: number; end: CiEnd }
  /** A pessoa clicou na notificação do agente (#72): abrir "Meus agentes" nele. */
  | { type: "focus"; agentId: string };
