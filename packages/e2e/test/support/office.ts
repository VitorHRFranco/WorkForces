import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect, createServer as createProbe, type AddressInfo } from "node:net";
import { EOL, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn as spawnPty, type IPty } from "@lydell/node-pty";
import { _electron, errors, expect, type ElectronApplication, type Page } from "@playwright/test";
import { channelPath } from "@workforces/bridge/channel";
import {
  type AiId,
  AgentToApp,
  LEGACY,
  LOCAL_PROTOCOL_VERSION,
  parseJson,
  parseOfficeMap,
  type AppBridge,
  type Appearance,
  type LocalStart,
  type OfficeMap,
  type Point,
  type StatKind,
} from "@workforces/protocol";
import WebSocket from "ws";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SERVER_CLI = join(ROOT, "packages", "server", "dist", "cli.js");
const BRIDGE_CLI = join(ROOT, "packages", "bridge", "dist", "cli.js");
/** O app do build: o `main` do package.json aponta para dist/main.js. */
const APP_DIR = join(ROOT, "packages", "app");
const SERVER_DIR = join(ROOT, "packages", "server");
/** O executável do Electron: o pacote `electron` do app devolve o caminho dele. */
const ELECTRON = createRequire(join(APP_DIR, "package.json"))("electron") as string;
const SqliteDb = createRequire(join(SERVER_DIR, "package.json"))("better-sqlite3") as new (file: string) => {
  prepare(sql: string): { run(...args: unknown[]): { changes: number } };
  close(): void;
};
const FAKE_AGENT = fileURLToPath(new URL("./fake-agent.mjs", import.meta.url));
export const PASSWORD = "senha-de-teste-e2e";
/** O token que o agente de brinquedo imprime (fake-agent.mjs); nunca pode chegar ao app. */
export const FAKE_TOKEN = "ghp_" + "E2Etokendebrinquedo".padEnd(36, "0");
/** Quanto uma caminhada pode levar até o avatar chegar (ou desistir com a posição na mensagem). */
const WALK_TIMEOUT_MS = 20_000;
/** De quanto em quanto a seta segurada se repete (mais devagar que um teclado de verdade: basta repor o aperto perdido). */
const KEY_REPEAT_MS = 250;
const TOLERANCE = 6;
/** Janela pequena: o jogo é desenhado por software sem GPU, e cada janela pesa na CPU. */
const APP_SIZE = { width: 960, height: 640 };
/** Quanto o app tem para sair sozinho antes de ser morto. */
const APP_CLOSE_MS = 10_000;
/** De quanto em quanto o harness tenta o canal local do agente, e até quando (o invólucro o abre logo depois do PTY). */
const CHANNEL_RETRY_MS = 200;
const CHANNEL_TIMEOUT_MS = 15_000;
/** Quanto do terminal do agente fica guardado para a mensagem de erro, se o canal não responder. */
const AGENT_OUTPUT_KEEP = 4_000;
/** Como no app: no Windows, antivírus e indexador seguram o arquivo por instantes, e a troca tenta de novo antes de desistir. */
const RENAME_RETRIES = 5;
const RENAME_WAIT_MS = 30;
const RENAME_BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);

export interface Account {
  name: string;
  /** Cookie de sessão, para chamar a API como a pessoa. */
  cookie: string;
}

export interface Size {
  width: number;
  height: number;
}

export interface LaunchOptions {
  /** Pasta de dados do app (padrão: uma nova dentro da pasta do teste); a mesma pasta reabre o mesmo perfil. */
  dataDir?: string;
  /**
   * Personagem gravado no perfil antes de abrir (só numa pasta de dados nova). Padrão: uma das 12 aparências de hoje,
   * para o app não abrir no "Personalizar" da primeira vez; `null` deixa o perfil vazio (primeira vez); `"broken"` põe uma
   * pasta no lugar do `profile.json`: a leitura dá vazio (primeira vez) e toda gravação do perfil falha, como um disco que recusa.
   */
  profile?: Appearance | null | "broken";
  /**
   * O nome gravado no perfil junto com o personagem (#49: é o nome da conta em todo escritório). Padrão: "teste". Só vale
   * com um personagem gravado (`profile` não nulo nem "broken").
   */
  name?: string;
  /**
   * A versão cujas novidades o perfil já viu (#137), gravada junto com o personagem. Padrão: "999.0.0", para nenhum teste abrir no
   * popup das novidades quando a versão do app subir.
   */
  newsSeen?: string;
  /** Tamanho da área da página (padrão: 960 × 640). */
  size?: Size;
  /** O executável de um app instalado (o WorkForces.exe), no lugar do Electron do repositório abrindo o app do build. */
  executablePath?: string;
  /**
   * O idioma do app (`WF_LANG`). Padrão: "pt-BR", o dos textos que os testes procuram; `null` não fixa nada, e o app
   * segue a escolha salva no perfil ou, sem ela, o idioma do sistema (#39).
   */
  lang?: "en" | "pt-BR" | null;
  /** Variáveis a mais no ambiente do app (por exemplo, o terminal e o agente de brinquedo do "Chamar agente" no Linux). */
  env?: Record<string, string>;
  /** O terminal desenha com a GPU da máquina, se houver (padrão: nunca, para os testes lerem o texto dele na página). */
  gpu?: boolean;
  /** Um WAV no lugar do apito do microfone de mentira, com a redução de ruído ligada, como no app de verdade. */
  micFile?: string;
  /** A primeira porta que o app tenta ao criar o escritório (`WF_HOST_FIRST_PORT`); padrão: a 4600 do app. */
  firstPort?: number;
}

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  dataDir: string;
}

/** O que o gravador de mensagens deixa na página. */
type RecordingWindow = { workforces: AppBridge; __e2eMessages?: string[] };

export interface AgentOptions {
  /** Qual IA a ponte abre (padrão: claude); o programa é sempre o de brinquedo. */
  ai?: AiId;
  /** Nome da pasta do projeto, que vira o rótulo do robô (padrão: projeto-<nome da pessoa>). */
  project?: string;
  /** Tamanho do terminal do agente (padrão: 100 × 30). */
  cols?: number;
  rows?: number;
  /** Pasta do projeto já pronta, no lugar de uma nova dentro da pasta do teste (as gravações do README usam o projeto de brinquedo). */
  cwd?: string;
  /** A IA instalada de verdade, no lugar do agente de brinquedo (só nas gravações locais do README, nunca nos testes). */
  real?: boolean;
}

/** O terminal de um agente aberto por `startAgent`. */
export interface AgentTerminal {
  /** Digita no terminal, como o dono no teclado dele. */
  write(data: string): void;
  /** O que o terminal mostrou até agora (só o fim). */
  output(): string;
}

/** A variável que troca o programa de cada IA pelo de brinquedo. */
export const AI_BIN: Record<AiId, string> = { claude: "WORKFORCES_CLAUDE_BIN", codex: "WORKFORCES_CODEX_BIN", gemini: "WORKFORCES_GEMINI_BIN" };

/** Uma pessoa no escritório sem o app: aparece online, anda e conversa, sem desenhar o jogo. */
export interface Presence {
  move(to: Point): void;
  chat(text: string): void;
}

/** Um número que o escritório já tinha (#176): `at` é o momento, e 0 põe no total de antes dos últimos dias. */
export interface PastStat {
  at: number;
  kind: StatKind | "since";
  value: number;
}

/**
 * Sobe o servidor do build numa pasta e porta temporárias e espera ele dizer que está no ar. `admins`: os donos (WF_ADMINS, #71).
 * `mapFile`: outro mapa (WF_MAP). `past`: os números de antes, já no banco.
 */
export async function startOffice(options: { admins?: string[]; mapFile?: string; past?: PastStat[] } = {}): Promise<Office> {
  const dir = mkdtempSync(join(tmpdir(), "wf-e2e-"));
  if (options.past) {
    const { openDb } = (await import(pathToFileURL(join(SERVER_DIR, "dist", "db.js")).href)) as { openDb(file: string): InstanceType<typeof SqliteDb> };
    mkdirSync(join(dir, "dados"));
    const db = openDb(join(dir, "dados", "workforces.db"));
    const put = db.prepare("insert into office_stats (hour, kind, value) values (?, ?, ?)");
    for (const { at, kind, value } of options.past) put.run(Math.floor(at / 3_600_000), kind, value);
    db.close();
  }
  const port = await freePort();
  const url = `http://localhost:${port}`;
  const server = spawn(process.execPath, [SERVER_CLI, "start"], {
    env: { ...process.env, WF_PORT: String(port), WF_PUBLIC_URL: url, WF_DATA_DIR: join(dir, "dados"), WF_ADMINS: (options.admins ?? []).join(","), ...(options.mapFile ? { WF_MAP: options.mapFile } : {}) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const abort = () => {
    if (server.exitCode === null && server.signalCode === null) server.kill();
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // A pasta temporária que sobrar não importa; o erro do servidor importa.
    }
  };
  await new Promise<void>((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`o servidor não subiu:${EOL}${output}`)), 20_000);
    const onData = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.includes("office online")) {
        clearTimeout(timer);
        resolve();
      }
    };
    server.stdout!.on("data", onData);
    // WF_E2E_DEBUG=1 mostra o log do servidor junto com o do teste.
    if (process.env.WF_E2E_DEBUG) {
      server.stdout!.pipe(process.stdout);
      server.stderr!.pipe(process.stderr);
    }
    server.stderr!.on("data", onData);
    server.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`o servidor saiu (${code}):${EOL}${output}`));
    });
  }).catch((error: unknown) => {
    abort();
    throw error;
  });
  let map: OfficeMap;
  try {
    map = parseOfficeMap(await (await fetch(`http://127.0.0.1:${port}/map/map.tmj`)).json());
  } catch (error) {
    abort();
    throw error;
  }
  return new Office(dir, url, port, server, map);
}

/** O `WF_LANG` do app: pt-BR por padrão; com `null`, nenhum (e um WF_LANG de fora não vaza para o app). */
function langEnv(lang: LaunchOptions["lang"]): Record<string, string> {
  return lang === null ? {} : { WF_LANG: lang ?? "pt-BR" };
}

/**
 * Na página: a placa de vídeo se apresenta como uma de software, e o terminal fica no desenho comum, com o texto na página
 * (#94). O mapa continua com a GPU da máquina: por software, com vários apps abertos, ele tomaria a CPU toda.
 */
function hideGpu(): void {
  const UNMASKED_RENDERER_WEBGL = 0x9246;
  const original = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, name: number): unknown {
    return name === UNMASKED_RENDERER_WEBGL ? "SwiftShader (teste)" : (original.call(this, name) as unknown);
  };
}

/** Quantos apps este processo já abriu: o perfil semeado vai variando entre as 12 aparências de hoje. */
let launched = 0;

/**
 * Abre o app do build (ou o instalado, com `options.executablePath`) numa pasta de dados própria (uma nova dentro de `dir`,
 * se `options.dataDir` não vier), sem depender de servidor nenhum. No Linux
 * sem chaveiro, `--password-store=basic` deixa o `safeStorage` no modo de texto do Chromium, e a sessão sobrevive ao reabrir.
 */
export async function launchApp(dir: string, options: LaunchOptions = {}): Promise<LaunchedApp> {
  const dataDir = options.dataDir ?? mkdtempSync(join(dir, "app-"));
  if (options.dataDir === undefined) {
    // A redução de ruído (#89) calaria o apito do microfone de mentira: só fica ligada com um som de voz.
    const profile = options.profile === undefined ? LEGACY[launched % LEGACY.length]! : options.profile;
    if (profile === "broken") mkdirSync(join(dataDir, "profile.json"));
    else if (profile !== null) writeFileSync(join(dataDir, "profile.json"), JSON.stringify({ appearance: profile, name: options.name ?? "teste", voice: { noiseReduction: options.micFile !== undefined }, newsSeen: options.newsSeen ?? "999.0.0" }));
  }
  launched++;
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== "WF_LANG"));
  // Microfone de mentira (#89), que apita: nenhum teste abre o microfone de verdade da máquina.
  // Nada sai nas caixas de som de quem roda os testes: o som é medido antes da saída. WF_E2E_SOUND=1 o deixa tocar.
  // O app instalado já sabe onde está o próprio código: só o Electron do repositório recebe a pasta do app.
  const app = await _electron.launch({
    executablePath: options.executablePath ?? ELECTRON,
    args: [...(options.executablePath ? [] : [APP_DIR]), "--password-store=basic", "--use-fake-device-for-media-stream", ...(process.env.WF_E2E_SOUND ? [] : ["--mute-audio"]), ...(options.micFile ? [`--use-file-for-fake-audio-capture=${options.micFile}`] : [])],
    // O passo do Firewall da primeira abertura (#40) nunca roda nos testes: a pergunta do Windows travaria o runner.
    env: {
      ...env,
      WF_APP_DATA_DIR: dataDir,
      WF_NO_FIREWALL_PROMPT: "1",
      // Nenhum teste mexe no perfil do Discord de quem os roda (#161): o canal aponta para onde não há nenhum.
      WF_E2E_DISCORD: join(dataDir, "sem-discord"),
      ...langEnv(options.lang),
      ...(options.firstPort === undefined ? {} : { WF_HOST_FIRST_PORT: String(options.firstPort) }),
      ...options.env,
    },
  });
  try {
    if (!options.gpu) await app.context().addInitScript(hideGpu);
    const page = await app.firstWindow();
    if (!options.gpu) await page.evaluate(hideGpu);
    await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]?.setContentSize(s.width, s.height), options.size ?? APP_SIZE);
    return { app, page, dataDir };
  } catch (error) {
    // Quem chamou não recebe o app para fechar depois: sem isto, o processo ficaria rodando até o fim do CI.
    await closeApp(app);
    throw error;
  }
}

/**
 * O pedido chega pelo depurador, que interrompe o app no meio de qualquer função: um canal fechado no meio da própria
 * leitura vira um erro do Node ("err" is out of range), com a caixa de erro do Electron segurando a saída (#172). Com o
 * `setImmediate`, o app sai entre um evento e outro, como quando alguém fecha a janela.
 */
async function quit(app: ElectronApplication): Promise<void> {
  const gone = app.waitForEvent("close", { timeout: 0 });
  gone.catch(() => {});
  await app.evaluate(({ app: electron }) => void setImmediate(() => electron.quit()));
  await gone;
}

/**
 * Fecha o app (pede para ele sair e espera o processo acabar), com prazo: se vencer, mata o processo. Devolve se
 * o app saiu sozinho, sem precisar ser morto.
 */
export async function closeApp(app: ElectronApplication): Promise<boolean> {
  let child: ReturnType<ElectronApplication["process"]>;
  try {
    child = app.process();
  } catch {
    return true; // já tinha morrido: não há o que fechar
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), APP_CLOSE_MS);
  });
  const closed = await Promise.race([quit(app).then(() => true, () => false), deadline]);
  clearTimeout(timer);
  if (closed || child.exitCode !== null || child.signalCode !== null) return true;
  // No Windows, o processo que o Playwright conhece é o cmd que abriu o Electron: matar só ele deixaria a janela aberta.
  if (process.platform === "win32") spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true, stdio: "ignore" });
  else child.kill();
  if (!(await waitExit(child, 5_000))) {
    child.kill("SIGKILL");
    await waitExit(child, 5_000);
  }
  return false;
}

export class Office {
  private readonly agents: IPty[] = [];
  /** O canal local de cada agente (fora do Windows, um socket Unix que sobra no disco se o invólucro for morto). */
  private readonly channels: string[] = [];
  private readonly apps: ElectronApplication[] = [];
  private readonly sockets: WebSocket[] = [];
  /** A pasta de dados do app aberto por `login`, por nome da conta: é onde fica o registro dos agentes dela. */
  private readonly appData = new Map<string, string>();
  /** O app e a pasta de dados de cada página aberta por `login` (para trocar o seletor de pastas e ler o agents.json). */
  private readonly launched = new Map<Page, { app: ElectronApplication; dataDir: string }>();
  /** `localhost:<porta>`, como o app mostra o escritório. */
  readonly host: string;

  constructor(
    private readonly dir: string,
    readonly url: string,
    private readonly port: number,
    private readonly server: ChildProcess,
    readonly map: OfficeMap,
  ) {
    this.host = new URL(url).host;
  }

  /** Cria a conta pelo `/api/join` (#42): nome novo, a conta nasce ali e já volta logada. */
  async account(name: string): Promise<Account> {
    const response = await this.post("/api/join", { name, password: PASSWORD });
    expect(response.status).toBe(201);
    return { name, cookie: response.headers.get("set-cookie")!.split(";")[0]! };
  }

  /** Abre o app do build (`launchApp`) numa pasta de dados dentro da pasta do escritório; o `stop` fecha o que sobrar. */
  async launchApp(options: LaunchOptions = {}): Promise<LaunchedApp> {
    const launched = await launchApp(this.dir, options);
    this.apps.push(launched.app);
    return launched;
  }

  /** Fecha o app (`closeApp`) e o tira da lista que o `stop` fecha. */
  async closeApp(app: ElectronApplication): Promise<void> {
    const index = this.apps.indexOf(app);
    if (index !== -1) this.apps.splice(index, 1);
    await closeApp(app);
  }

  /** Abre o app (com o nome da conta no perfil) e entra por "Entrar num escritório" (IP e Porta, e depois a senha), e espera o mapa carregar. */
  async login(account: Account, size?: Size, env?: Record<string, string>, options: { pickDesk?: boolean; gpu?: boolean; micFile?: string } = {}): Promise<Page> {
    const { app, page, dataDir } = await this.launchApp({ size, name: account.name, gpu: options.gpu, micFile: options.micFile, ...(env ? { env } : {}) });
    this.launched.set(page, { app, dataDir });
    const haveAccount = page.getByRole("button", { name: "Entrar num escritório" });
    // A tela inicial na janela é a página do app já carregada: o gravador fica nela até o fim do teste.
    await haveAccount.waitFor();
    await page.evaluate(() => {
      const target = window as unknown as RecordingWindow;
      const messages: string[] = [];
      target.__e2eMessages = messages;
      target.workforces.socket.onEvent((_id, event) => {
        if (event.type === "message") messages.push(event.data);
      });
    });
    await haveAccount.click();
    // O endereço em dois campos (#40): IP e Porta.
    const address = new URL(this.url);
    // O escritório de teste é http em localhost: o http:// digitado fica (o padrão do app é https).
    await page.getByRole("textbox", { name: "IP" }).fill(address.protocol === "http:" ? `http://${address.hostname}` : address.hostname);
    await page.getByRole("textbox", { name: "Porta" }).fill(address.port);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("textbox", { name: "Senha" }).fill(PASSWORD);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForFunction(() => "__workforces" in window);
    // A primeira entrada pede a mesa (#68): o padrão escolhe a primeira livre; `pickDesk: false` deixa na escolha.
    if (options.pickDesk !== false) await pickFirstFreeDesk(page);
    this.appData.set(account.name, dataDir);
    return page;
  }

  /** Tira a janela da tela, como a bandeja (a pessoa fica Ausente), ou a traz de volta. */
  async setWindowShown(page: Page, shown: boolean): Promise<void> {
    await this.appFor(page).evaluate(({ BrowserWindow }, show) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      if (show) window.show();
      else window.hide();
    }, shown);
  }

  /** O app (processo principal) da página aberta por `login`. */
  appFor(page: Page): ElectronApplication {
    const found = this.launched.get(page);
    if (!found) throw new Error("essa página não foi aberta pelo login");
    return found.app;
  }

  /** A pasta de dados do app da página aberta por `login`. */
  dataDirFor(page: Page): string {
    const found = this.launched.get(page);
    if (!found) throw new Error("essa página não foi aberta pelo login");
    return found.dataDir;
  }

  /** O que a página recebeu do escritório pelo socket do app (cada mensagem como texto), desde o login. */
  messagesFor(page: Page): Promise<string[]> {
    return page.evaluate(() => (window as unknown as RecordingWindow).__e2eMessages ?? []);
  }

  /**
   * A ponte de verdade, num PTY, rodando um agente de brinquedo (um .mjs) no lugar da IA. Como o
   * app faz: o endereço e o token vão pelo canal local do agente, num `start`, e nunca pela linha de comando. Com o app
   * da conta aberto, o agente entra no registro dele, como se o próprio app o tivesse aberto ("Meus agentes" só mostra esses).
   */
  async startAgent(account: Account, agentScript: string = FAKE_AGENT, options: AgentOptions = {}): Promise<AgentTerminal> {
    const created = await this.post("/api/tokens", { name: "e2e" }, account);
    expect(created.status).toBe(201);
    const { token } = (await created.json()) as { token: string };
    const label = options.project ?? `projeto-${account.name}`;
    const project = options.cwd ?? join(this.dir, label);
    mkdirSync(project, { recursive: true });
    const agentId = randomUUID();
    const channelId = randomBytes(16).toString("hex");
    const channel = channelPath(channelId);
    const agent = spawnPty(process.execPath, [BRIDGE_CLI, options.ai ?? "claude", "--agent-id", agentId, "--channel", channelId], {
      name: "xterm-256color",
      cols: options.cols ?? 100,
      rows: options.rows ?? 30,
      cwd: project,
      env: options.real ? { ...process.env } : { ...process.env, [AI_BIN[options.ai ?? "claude"]]: fakeClaude(this.dir, account.name, agentScript) },
    });
    this.agents.push(agent);
    this.channels.push(channel);
    // O que o terminal mostrou e se o invólucro saiu: sem isso, um canal que não abre só daria "não respondeu".
    let output = "";
    let exitCode: number | null = null;
    agent.onData((data) => {
      output = (output + data).slice(-AGENT_OUTPUT_KEEP);
    });
    agent.onExit(({ exitCode: code }) => {
      exitCode = code;
    });
    try {
      await deliverStart(channel, { type: "start", server: this.url, token, label, secretPatterns: [] }, () => exitCode === null);
    } catch (error) {
      const status = exitCode === null ? "ainda rodando" : `saiu com ${exitCode}`;
      throw new Error(`o agente ${label} não recebeu o start pelo canal local (${status}):${EOL}${output}`, { cause: error });
    }
    const dataDir = this.appData.get(account.name);
    if (dataDir !== undefined) await recordAgent(dataDir, { channelId, agentId, office: this.url, user: account.name, at: Date.now(), folder: project });
    return { write: (data) => agent.write(data), output: () => output };
  }

  /** Entra no escritório só com a conexão do cliente, sem abrir o app (um app a menos desenhando o jogo). */
  async connect(account: Account): Promise<Presence> {
    const socket = new WebSocket(`ws://127.0.0.1:${this.port}/ws/client`, { headers: { origin: this.url, cookie: account.cookie } });
    this.sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once("message", () => resolve()); // o welcome
      socket.once("error", reject);
      socket.once("close", (code) => reject(new Error(`o escritório fechou a conexão de ${account.name} (${code})`)));
    });
    const send = (message: object) => socket.send(JSON.stringify(message));
    return {
      move: (to) => send({ type: "move", x: to.x, y: to.y, dir: "up", moving: false }),
      chat: (text) => send({ type: "chat", text }),
    };
  }

  async stop(): Promise<void> {
    // Primeiro os apps e as conexões: abertos, eles ficam reconectando enquanto o servidor para.
    await Promise.all(this.apps.slice().map((app) => this.closeApp(app)));
    closeAgentTerminals();
    for (const socket of this.sockets.splice(0)) socket.terminate();
    // No Windows a pasta temporária só sai depois que a ponte (com o cwd lá dentro) termina.
    await Promise.all(this.agents.splice(0).map((agent) => new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 5_000);
      agent.onExit(() => {
        clearTimeout(timer);
        resolve();
      });
      agent.kill();
    })));
    // Os sockets que os invólucros mortos deixaram: o app dos próximos testes nem tenta conectar neles.
    if (process.platform !== "win32") for (const channel of this.channels.splice(0)) rmSync(channel, { force: true });
    // Com prazo: esperar a saída sem limite já travou o afterAll por 90 s.
    this.server.kill();
    if (!(await waitExit(this.server, 10_000))) {
      this.server.kill("SIGKILL");
      await waitExit(this.server, 5_000);
    }
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  private post(path: string, body: unknown, account?: Account): Promise<Response> {
    return fetch(`http://127.0.0.1:${this.port}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: this.url, ...(account ? { cookie: account.cookie } : {}) },
      body: JSON.stringify(body),
    });
  }

  /** O programa de brinquedo para as variáveis de `AI_BIN`, para o app que chama o agente pelo menu (`fakeClaude`). */
  fakeClaude(name: string): string {
    return fakeClaude(this.dir, name);
  }

  /** Ajusta `starts_at` de uma reunião marcada direto no banco SQLite do servidor de teste (#124). */
  shiftScheduledMeeting(title: string, startsAt: number): number {
    const db = new SqliteDb(join(this.dir, "dados", "workforces.db"));
    try {
      return db.prepare("update scheduled_meetings set starts_at = ? where title = ?").run(startsAt, title).changes;
    } finally {
      db.close();
    }
  }
}

/** O programa das variáveis de `AI_BIN` precisa ser um executável: um .cmd no Windows, um script de shell nos outros. */
export function fakeClaude(dir: string, name: string, script: string = FAKE_AGENT): string {
  if (process.platform === "win32") {
    const file = join(dir, `agente-${name}.cmd`);
    writeFileSync(file, `@"${process.execPath}" "${script}" %*${EOL}`);
    return file;
  }
  const file = join(dir, `agente-${name}.sh`);
  writeFileSync(file, `#!/bin/sh${EOL}exec "${process.execPath}" "${script}" "$@"${EOL}`);
  chmodSync(file, 0o755);
  return file;
}

/** Troca o seletor de pastas do processo principal; cada chamada soma 1 em `globalThis.__wfPicked` (o teste confere que ele abriu). */
export async function stubPicker(app: ElectronApplication, path: string | null): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    const marks = globalThis as unknown as { __wfPicked?: number };
    marks.__wfPicked = 0;
    dialog.showOpenDialog = (async () => {
      marks.__wfPicked = (marks.__wfPicked ?? 0) + 1;
      return chosen === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [chosen] };
    }) as typeof dialog.showOpenDialog;
  }, path);
}

/** Troca a janela "Salvar imagem" do quadro (#119) por um arquivo fixo, sem abrir a pasta dele. */
export async function stubSaveImage(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog, shell }, filePath) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    shell.showItemInFolder = () => {};
  }, path);
}

/**
 * As janelas de agente que o app abriu pelo "Chamar agente": o terminal fica aberto depois do teste, e a janela do agente
 * que saiu com erro espera um Enter. No Linux (#16) o título delas começa com "WorkForces · ". No Windows são abas do
 * Windows Terminal: encerra só a ponte que roda um agente de brinquedo do e2e (e a árvore dela), o que fecha a aba e solta
 * a pasta do agente; as outras janelas do terminal ficam.
 */
export function closeAgentTerminals(): void {
  if (process.platform === "win32") {
    const script =
      "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -like '*\\wf-e2e-*\\agente-*.cmd*' } | " +
      "ForEach-Object { taskkill /T /F /PID $_.ParentProcessId | Out-Null }";
    try {
      execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: "ignore" });
    } catch {
      // Nenhuma aberta.
    }
    return;
  }
  if (process.platform !== "linux") return;
  try {
    execFileSync("pkill", ["-f", "WorkForces · "], { stdio: "ignore" });
  } catch {
    // Nenhuma aberta.
  }
}

/** O assento da mesa (o primeiro dentro da zona dela): quem para ali aparece sentado para os outros. */
export function deskSeat(map: OfficeMap, deskId: string): Point {
  const zone = map.desks.find((candidate) => candidate.id === deskId)?.zone;
  const seat = zone && map.seats.find((s) => s.x >= zone.x && s.x <= zone.x + zone.width && s.y >= zone.y && s.y <= zone.y + zone.height);
  if (!seat) throw new Error(`a mesa ${deskId} não tem assento no mapa`);
  return { x: seat.x, y: seat.y };
}

/**
 * Um ponto dentro da zona da mesa, no centro da largura e perto do fundo (onde fica a cadeira, fora do móvel). O centro
 * dá folga dos dois lados: no runner lento o avatar passa do alvo e ainda não sai da zona.
 */
export function deskSpot(map: OfficeMap, deskId: string): Point {
  const desk = map.desks.find((candidate) => candidate.id === deskId);
  if (!desk) throw new Error(`mesa ${deskId} não está no mapa`);
  return { x: desk.zone.x + desk.zone.width / 2, y: desk.zone.y + desk.zone.height - 8 };
}

/**
 * Anda com as setas até o alvo, um eixo de cada vez: segura a seta e solta quando o avatar passa do alvo, conferindo a
 * cada quadro da página (sem GPU o jogo desenha poucos quadros por segundo, e toques curtos passariam do ponto).
 *
 * A seta segurada se repete, como num teclado de verdade: o jogo descarta a tecla que chega antes de ele ter as setas de
 * volta (o Esc do chat só as devolve depois do quadro seguinte), e o primeiro aperto sozinho se perderia.
 */
export async function walkTo(page: Page, target: Point, order: readonly ("x" | "y")[] = ["x", "y"]): Promise<void> {
  for (const axis of order) {
    const from = await position(page);
    const delta = target[axis] - from[axis];
    if (Math.abs(delta) <= TOLERANCE) continue;
    const forward = delta > 0;
    const key = axis === "x" ? (forward ? "ArrowRight" : "ArrowLeft") : forward ? "ArrowDown" : "ArrowUp";
    const deadline = Date.now() + WALK_TIMEOUT_MS;
    await page.keyboard.down(key);
    try {
      for (;;) {
        try {
          await page.waitForFunction(
            ({ axis, goal, forward }) => {
              const at = (window as unknown as { __workforces: { position(): Point } }).__workforces.position()[axis];
              return forward ? at >= goal : at <= goal;
            },
            { axis, goal: target[axis], forward },
            { polling: "raf", timeout: Math.max(1, Math.min(KEY_REPEAT_MS, deadline - Date.now())) },
          );
          break;
        } catch (error) {
          if (!(error instanceof errors.TimeoutError) || Date.now() >= deadline) throw error;
          await page.keyboard.down(key); // a repetição (KeyboardEvent.repeat)
        }
      }
    } catch (error) {
      throw new Error(`o avatar não chegou a ${axis}=${target[axis]}: parou em ${JSON.stringify(await position(page))}`, {
        cause: error,
      });
    } finally {
      await page.keyboard.up(key);
    }
  }
}

function position(page: Page): Promise<Point> {
  return page.evaluate(() => (window as unknown as { __workforces: { position(): Point } }).__workforces.position());
}

/**
 * Faz o papel do app no canal local do agente: tenta conectar a cada 200 ms (o invólucro abre o canal logo depois de
 * subir) e, conectado, manda `hello` e `start` e espera o `info` com o escritório. Desiste se o agente sair.
 */
async function deliverStart(path: string, start: LocalStart, alive: () => boolean): Promise<void> {
  const deadline = Date.now() + CHANNEL_TIMEOUT_MS;
  let reason = "o canal não abriu";
  while (Date.now() < deadline && alive()) {
    try {
      await sendStart(path, start, deadline - Date.now());
      return;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, CHANNEL_RETRY_MS));
  }
  throw new Error(alive() ? `sem confirmação em ${CHANNEL_TIMEOUT_MS / 1000} s: ${reason}` : `o agente saiu: ${reason}`);
}

/**
 * Uma conexão com o canal: uma mensagem JSON por linha. Fecha logo depois do `info` com o escritório, porque o canal
 * atende um cliente por vez e o app do teste conecta nele depois. Se outro cliente derrubar esta conexão depois do
 * `start`, a próxima tentativa recebe no primeiro `info` o escritório que já ficou valendo.
 */
function sendStart(path: string, start: LocalStart, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect(path);
    let pending = "";
    let sent = false;
    let done = false;
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (error) {
        socket.destroy();
        reject(error);
      } else {
        socket.end();
        resolve();
      }
    };
    const timer = setTimeout(() => finish(new Error("o agente não respondeu no prazo")), timeoutMs);
    const send = (message: object) => socket.write(`${JSON.stringify(message)}\n`);
    socket.setEncoding("utf8");
    socket.on("connect", () => send({ type: "hello", protocol: LOCAL_PROTOCOL_VERSION }));
    socket.on("data", (chunk: string | Buffer) => {
      pending += String(chunk);
      for (let end = pending.indexOf("\n"); end !== -1 && !done; end = pending.indexOf("\n")) {
        const message = parseJson(AgentToApp, pending.slice(0, end));
        pending = pending.slice(end + 1);
        // Até o `info` com o escritório, o resto (quadros, status) não interessa.
        if (message?.type !== "info") continue;
        if (message.office === start.server) finish();
        else if (message.office !== null) finish(new Error(`o agente já está noutro escritório (${message.office})`));
        else if (!sent) {
          sent = true;
          send(start);
        }
      }
    });
    socket.on("error", (error) => finish(error));
    socket.on("close", () => finish(new Error("o canal fechou antes de confirmar o escritório")));
  });
}

/**
 * Acrescenta o agente ao `local-agents.json` do app, como o app faz ao entregar o `start`. O app relê o arquivo a cada
 * `scan`: a gravação passa por um temporário de nome único e um `rename` (com novas tentativas, como no app), e ele nunca
 * lê um arquivo pela metade.
 */
async function recordAgent(dataDir: string, record: { channelId: string; agentId: string; office: string; user: string; at: number; folder: string }): Promise<void> {
  const file = join(dataDir, "local-agents.json");
  let agents: unknown[] = [];
  try {
    agents = (JSON.parse(readFileSync(file, "utf8")) as { agents: unknown[] }).agents;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const tmp = `${file}.${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, agents: [...agents, record] }, null, 2));
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(tmp, file);
      return;
    } catch (error) {
      if (attempt >= RENAME_RETRIES || !RENAME_BUSY.has((error as NodeJS.ErrnoException).code ?? "")) {
        rmSync(tmp, { force: true });
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, RENAME_WAIT_MS));
    }
  }
}

/** Resolve `true` quando o processo sai e `false` se o prazo acabar antes. */
function waitExit(child: ChildProcess, ms: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      resolve(false);
    }, ms);
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    child.once("exit", onExit);
  });
}

/** Uma porta livre agora: um servidor de sonda pega uma qualquer em 127.0.0.1 e a solta. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createProbe();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** Onde a cena da página desenha o boneco da pessoa com esse nome (null se não está na cena). */
export function positionOf(page: Page, name: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate((who) => (window as unknown as { __workforces: { positionOf(name: string): { x: number; y: number } | null } }).__workforces.positionOf(who), name);
}

/** Espera o boneco da pessoa chegar perto (±2 px) do ponto: a posição chega pelo servidor e é interpolada na cena. */
export async function waitArrived(page: Page, name: string, at: { x: number; y: number }): Promise<void> {
  await expect
    .poll(async () => {
      const seen = await positionOf(page, name);
      return seen !== null && Math.abs(seen.x - at.x) <= 2 && Math.abs(seen.y - at.y) <= 2;
    })
    .toBe(true);
}

/** Uma asserção negativa no tempo: o valor continua o esperado a cada 100 ms, por `ms`. Falha na primeira diferença. */
export async function stays<T>(read: () => Promise<T>, expected: T, ms = 1_000): Promise<void> {
  for (let waited = 0; waited <= ms; waited += 100) {
    const value: unknown = await read();
    expect(value).toEqual(expected);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}


type ChoosingHook = { __workforces: { choosing(): boolean; freeDeskIds(): string[]; myDeskId(): string | null; deskScreenPoint(id: string): Point | null } };

/**
 * Na primeira entrada num escritório o app pede a mesa (#68): clica na primeira mesa livre, na ordem do mapa (a mesma que o
 * servidor dava antes), e espera entrar. Quem já tem mesa entra direto, e aí não faz nada.
 */
export async function pickFirstFreeDesk(page: Page): Promise<void> {
  const choosing = await page.evaluate(() => (window as unknown as ChoosingHook).__workforces.choosing());
  if (choosing) await pickDesk(page);
  // Durante a escolha o chat e os botões não estão na tela: só depois deles o teclado do escritório vale.
  await page.locator(".chat-button").waitFor();
}

async function pickDesk(page: Page): Promise<void> {
  const deskId = await page.evaluate(() => (window as unknown as ChoosingHook).__workforces.freeDeskIds()[0] ?? null);
  if (deskId === null) throw new Error("nenhuma mesa livre para escolher");
  // A câmera da escolha mostra o mapa inteiro: o ponto já está na tela.
  await expect.poll(() => page.evaluate((id) => (window as unknown as ChoosingHook).__workforces.deskScreenPoint(id), deskId)).not.toBeNull();
  const point = (await page.evaluate((id) => (window as unknown as ChoosingHook).__workforces.deskScreenPoint(id), deskId))!;
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as ChoosingHook).__workforces.myDeskId())).toBe(deskId);
  await expect.poll(() => page.evaluate(() => (window as unknown as ChoosingHook).__workforces.choosing())).toBe(false);
}

const TOY_WINDOW = fileURLToPath(new URL("./toy-window.mjs", import.meta.url));
/** A cor da janela de brinquedo. */
export const TOY_COLOR = [0, 200, 80] as const;

/**
 * Abre a janela de brinquedo para compartilhar (#118) e deixa a lista de `page` só com ela: as janelas e a tela de quem roda
 * os testes não chegam nem às miniaturas. No CI, sem gerenciador de janelas, o que se compartilha é a tela virtual inteira.
 */
export async function openToyWindow(office: Office, page: Page, options: { color?: string } = {}): Promise<{ choice: RegExp; wholeScreen: boolean; animate(): Promise<void>; only(): Promise<void>; close(): Promise<void> }> {
  const title = `brinquedo-${randomUUID().slice(0, 8)}`;
  const toy = await _electron.launch({ executablePath: ELECTRON, args: [TOY_WINDOW, title] });
  const toyPage = await toy.firstWindow();
  if (options.color) await toyPage.evaluate((color) => (document.body.style.background = color), options.color);
  const wholeScreen = process.platform === "linux" && process.env.CI !== undefined;
  /** Daqui em diante, a lista do app só tem esta janela. */
  const only = () =>
    office.appFor(page).evaluate(
      ({ desktopCapturer }, { only, screens }) => {
        const kept = globalThis as unknown as { __allSources?: typeof desktopCapturer.getSources };
        const all = (kept.__allSources ??= desktopCapturer.getSources.bind(desktopCapturer));
        desktopCapturer.getSources = async (options) => (await all(options)).filter(({ id, name }) => (screens ? id.startsWith("screen:") : name === only));
      },
      { only: title, screens: wholeScreen },
    );
  await only();
  /** Um cantinho que pisca: daí em diante há sempre quadro novo para mandar. */
  const animate = () =>
    toyPage.evaluate(() => {
      const dot = document.querySelector<HTMLElement>("i")!;
      setInterval(() => (dot.style.background = dot.style.background === "black" ? "white" : "black"), 50);
    }).then(() => undefined);
  return { choice: wholeScreen ? /^Monitor 1$/ : new RegExp(title), wholeScreen, animate, only, close: async () => void (await closeApp(toy)) };
}

/** Do salão ao corredor, na frente da porta da sala de reunião. */
export async function walkToMeetingDoor(page: Page): Promise<void> {
  await walkTo(page, { x: 530, y: 416 }, ["x", "y"]);
  await walkTo(page, { x: 992, y: 416 }, ["x"]);
}

/** Entra na sala de reunião pela porta e para embaixo da mesa, em `x`. */
export async function enterMeetingRoom(page: Page, x = 860): Promise<void> {
  await walkToMeetingDoor(page);
  await walkTo(page, { x: 992, y: 262 }, ["y"]);
  await walkTo(page, { x, y: 262 }, ["x"]);
}

type WallHook = { __workforces: { tvs(): ({ room: string; shows: string } & Point)[]; boardScreenPoint(id: string): Point | null } };

/** Clica em algo da parede da sala. Fora da tela, o mapa é afastado antes. */
async function clickWall(page: Page, spot: () => Promise<Point | null>): Promise<void> {
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  /** Onde ele está, com o zoom e a câmera já parados; null fora da tela. */
  const resting = async () => {
    const before = await spot();
    await page.waitForTimeout(150);
    const at = await spot();
    return at && before && Math.hypot(at.x - before.x, at.y - before.y) < 1 && at.x > 0 && at.x < width && at.y > 0 && at.y < height ? at : null;
  };
  if (!(await resting())) {
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.wheel(0, 3000);
    await expect.poll(resting).not.toBeNull();
  }
  const { x, y } = (await resting())!;
  await page.mouse.click(x, y);
}

/** Escolhe o status (#177) em "Escritório" → status: "Ocupado", "Em foco por 25 min", "Em foco sem limite"… O menu começa fechado. */
export async function pickStatus(page: Page, option: string, current = "Disponível"): Promise<void> {
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  await page.getByRole("button", { name: current, exact: true }).click();
  await page.getByRole("group", { name: "Seu status" }).getByRole("button", { name: option }).click();
}

/** Abre o cartão da reunião na TV da sala (#150), com a pessoa já dentro dela. Aberto, não faz nada. */
export async function openTv(page: Page): Promise<void> {
  const card = page.getByRole("group", { name: "Reunião", exact: true });
  if (!(await card.isVisible())) await clickWall(page, () => page.evaluate(() => (window as unknown as WallHook).__workforces.tvs()[0] ?? null));
  await expect(card).toBeVisible();
}

/** Abre o quadro na parede da sala (#119), com a pessoa já dentro dela. */
export async function openWallBoard(page: Page): Promise<void> {
  await clickWall(page, () => page.evaluate(() => (window as unknown as WallHook).__workforces.boardScreenPoint("quadro-reuniao")));
  await expect(page.getByRole("dialog", { name: "Quadro branco" })).toBeVisible();
}

/** Sai da sala de reunião pela porta e volta ao salão. */
export async function leaveMeetingRoom(page: Page): Promise<void> {
  await walkTo(page, { x: 992, y: 262 }, ["x"]);
  await walkTo(page, { x: 992, y: 416 }, ["y"]);
  await walkTo(page, { x: 530, y: 416 }, ["x"]);
}
