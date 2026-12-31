import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir, hostname, release } from "node:os";
import { join } from "node:path";
import * as tls from "node:tls";
import { fileURLToPath } from "node:url";
import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from "electron";
import electronUpdater from "electron-updater";
import { channelDir } from "@workforces/bridge/channel";
import { AgentLabel, designFile, type CiEnd, pickLanguage, isLang, ALIAS_PATTERN, Appearance, DeskStyle, RobotStyle, RenameRequest, HostSettingsInput, LOCAL_INPUT_MAX, PastePart, TerminalMouse, parseAppearance, parsePrUrl, parseVoicePrefs, type AiId, type AppRoute, type BoardSaveResult, type HostConfigResult, type InstalledAis, type LocalAgentInfo, type LocalPullRequest, type SoundPrefs } from "@workforces/protocol";
import { boardImageFilename, validateBoardPng } from "./board-save.js";
import { ensureBridgeToken, tokenName } from "./agents/bridge-token.js";
import { FolderStore, folderKey } from "./agents/folders.js";
import { makePickAndSpawn } from "./agents/pick-and-spawn.js";
import { AgentLauncher } from "./agents/launcher.js";
import { findGh, Gh } from "./agents/gh.js";
import { findGit, LineCounter } from "./agents/line-count.js";
import { LocalAgents } from "./agents/local-agents.js";
import { AgentRecordStore } from "./agents/records.js";
import { AgentIdStore } from "./agents/agent-ids.js";
import { AttentionGate } from "./agents/attention.js";
import { AgentHistory, ownerMatches, type HistoryOwner } from "./agents/history.js";
import { DiscordIpc, discordOpen, discordPaths } from "./discord/ipc.js";
import { DISCORD_CLIENT_ID, DiscordPresence } from "./discord/presence.js";
import { countOpenAgents, countOpenAgentsLinux } from "./agents/open-agents.js";
import { linuxTerminalSpawner } from "./agents/linux-terminal.js";
import { findNode, windowsTerminalSpawner } from "./agents/windows-terminal.js";
import { listAddresses } from "./host/addresses.js";
import { Host, type HostTurnOn } from "./host/host.js";
import { canListen } from "./host/ports.js";
import { EmbeddedServer } from "./host/server-process.js";
import { DEFAULT_HOST_PORT, HostSettingsStore } from "./host/settings.js";
import { routerPortMapper } from "./host/wan.js";
import { buildDiagnostic, bridgeLogPath } from "./log/diagnostic.js";
import { createLogger } from "./log/logger.js";
import { mainLog, setMainLogger, withReason } from "./log/main-log.js";
import { PageLogGate } from "./log/page-log.js";
import { ensureFirewall, shouldAskFirewall } from "./runtime/firewall-permit.js";
import { probeFirewall, shouldProbeFirewall } from "./runtime/firewall-probe.js";
import { cleanupRuntimes, ensureRuntime } from "./runtime/install.js";
import { hasConversation } from "./agents/ai-history.js";
import { hasProgram, installedAis } from "./agents/has-program.js";
import { packagedSource, pageFiles, runtimeRootDir, userDataDir, type Runtime } from "./runtime/layout.js";
import { checkReachable } from "./net/forward.js";
import { SocketRelay } from "./net/office-socket.js";
import { SCREEN_LINK, SideSocket, VOICE_LINK } from "./net/side-socket.js";
import { ScreenCapture } from "./screen/capture.js";
import { CaptureGrant } from "./screen/grant.js";
import { isMirror } from "./screen/mirror.js";
import { SharingWindow } from "./screen/sharing-window.js";
import { asksSystem, hasSound, listSources, THUMBNAIL } from "./screen/sources.js";
import { allowPermission } from "./page/permissions.js";
import { fetchAnchor, officeFetch, trustOnFirstUse } from "./net/pinned.js";
import { parseOfficeAddress } from "./links.js";
import { OfficeStore, type SecretBox } from "./offices/store.js";
import { createPageHandler, PAGE_HOST } from "./page/handler.js";
import { AppState } from "./state.js";
import { ProfileStore } from "./profile.js";
import { pendingNews } from "./news.js";
import { initialProfileName } from "./profile-name.js";
import { wantsQuit } from "./quit-arg.js";
import { restartToUpdate, startUpdates, takeResumeMark, updateFeed, writeResumeMark, type Updater } from "./update.js";
import { appLanguage, setAppLanguage, tr } from "./i18n.js";
import { cleanNotificationText, formatScheduleNotification } from "./schedule-notify.js";

const PAGE_PREFIX = `app://${PAGE_HOST}/`;
const MAX_TEXT = 2048;
/** Quanto a saída espera o escritório deste computador desligar antes de sair assim mesmo (#17). */
const QUIT_DEADLINE_MS = 30_000;
const MAX_SOCKET_TEXT = 64 * 1024;

const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
const isSocketId = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;
const isAlias = (value: unknown): value is string => isText(value, 32) && ALIAS_PATTERN.test(value);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const isAgentId = (value: unknown): value is string => isText(value, 36) && UUID.test(value);
const isInput = (value: unknown): value is string => isText(value, LOCAL_INPUT_MAX) && value.length > 0;

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Só a página empacotada fala com o processo principal. */
const fromPage = (event: IpcMainEvent | IpcMainInvokeEvent): boolean => event.senderFrame?.url.startsWith(PAGE_PREFIX) === true;

let tray: Tray | null = null; // no módulo: sem referência o coletor de lixo remove o ícone da bandeja

// Falha ao iniciar não pode deixar um processo sem janela segurando o bloqueio de instância única.
const fail = (error: unknown): void => {
  mainLog.error("app", "o WorkForces não conseguiu abrir", error);
  app.exit(1);
};

/**
 * O `fetch` e o `ws` do processo principal passam a confiar também nas CAs instaladas no sistema (no Windows, o
 * repositório de certificados), além das que vêm com o Node: a CA da rede interna instalada na máquina vale para o app.
 */
function trustSystemCertificates(): void {
  if (typeof tls.getCACertificates !== "function" || typeof tls.setDefaultCACertificates !== "function") return;
  try {
    tls.setDefaultCACertificates([...tls.getCACertificates("default"), ...tls.getCACertificates("system")]);
  } catch (error) {
    logger.warn("app", withReason("não consegui usar os certificados do sistema; só as CAs do Node valem", error));
  }
}

// A pasta de dados precisa ser trocada antes de qualquer uso (o E2E usa uma por instância).
app.setPath("userData", userDataDir(process.env, app.getPath("appData")));

// O log único do processo principal, na pasta de dados já fixada.
const logger = createLogger({ dir: join(app.getPath("userData"), "logs") });
setMainLogger(logger);

/** Um `log(message)` dos módulos que grava com a origem; tira o prefixo que a mensagem já traz (ex.: "[escritório] "). */
const logTo =
  (source: string, level: "info" | "warn" | "error" = "warn", prefix?: string) =>
  (message: string): void => {
    const text = prefix !== undefined && message.startsWith(prefix) ? message.slice(prefix.length) : message;
    logger[level](source, text);
  };

// Só registra: o `uncaughtExceptionMonitor` não muda o que o Electron faz depois (a caixa de erro dele continua).
process.on("uncaughtExceptionMonitor", (error, origin) => {
  logger.error("app", origin === "unhandledRejection" ? "promessa rejeitada sem tratamento" : "exceção sem tratamento", error);
});
// No processo principal do Electron, a promessa rejeitada sem tratamento não passa pelo monitor acima (conferido no #13):
// sem este ouvinte ela só virava um aviso no console, fora do app.log. Ouvir não derruba nem segura nada: o app segue.
process.on("unhandledRejection", (reason) => {
  logger.error("app", "promessa rejeitada sem tratamento", reason);
});

// A música do lounge (#125) não faz do app um tocador de mídia: a tecla de pausar do teclado continua sendo do Spotify, e o WorkForces
// não aparece na lista de tocadores do Windows (nem no MPRIS, no Linux).
app.commandLine.appendSwitch("disable-features", "HardwareMediaKeyHandling,MediaSessionService");
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// `--quit` é para a instância aberta (pelo second-instance). Sem nenhuma aberta, sai logo: não abre janela nem cria nada.
if (!app.requestSingleInstanceLock() || wantsQuit(process.argv)) app.quit();
else start().catch(fail);

async function start(): Promise<void> {
  const versionLine = `WorkForces ${app.getVersion()} · Electron ${process.versions.electron} · ${process.platform} ${release()} · ${app.isPackaged ? "instalado" : "em desenvolvimento"}`;
  logger.info("app", versionLine);
  // Só vale antes do `ready`: por isso a escolha (#94) é lida já aqui, e mudá-la pede abrir o app de novo.
  const profile = new ProfileStore(join(app.getPath("userData"), "profile.json"));
  if (!profile.gpu()) {
    logger.info("app", "aceleração por GPU desligada nas Configurações");
    app.disableHardwareAcceleration();
  }
  let quitting = false;
  /** Alguém pediu para sair de verdade (before-quit): um reinício para atualizar que falha não desfaz isso. */
  let quitAsked = false;
  let window: BrowserWindow | null = null;
  /** A pessoa está no modo Ocupado (#106): nada pisca nem vira notificação. */
  let personBusy = false;
  let state: AppState | null = null;
  let relay: SocketRelay | null = null;
  let localAgents: LocalAgents | null = null;
  let agentHistory: AgentHistory | null = null;
  let host: Host | null = null;
  /** O escritório deste computador já foi desligado na saída: o próximo `before-quit` sai de vez. */
  let hostOff = false;
  /** A saída já pediu o desligar (uma vez só; outro "Sair" no meio só espera o mesmo). */
  let hostStopping = false;
  /** Os agentes que a página está assistindo: ao trocar de escritório, o app para de assistir todos (eles continuam rodando). */
  const watched = new Set<string>();
  const stopWatching = (): void => {
    for (const agentId of watched) localAgents?.unwatch(agentId);
    watched.clear();
  };

  /** Manda para a página, a menos que a janela já tenha sido destruída. */
  const sendToPage = (channel: string, ...args: unknown[]): void => {
    if (window && !window.isDestroyed()) window.webContents.send(channel, ...args);
  };

  const showWindow = (): void => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };

  /**
   * Tira o foco da janela do agente, que o Windows Terminal ativa sozinho já minimizada (#54). O `focus()` sozinho o
   * Windows recusa (o app não está na frente); minimizar e restaurar a janela do app ele aceita.
   */
  const takeFocusBack = (): void => {
    if (!window || window.isDestroyed()) return;
    window.minimize();
    window.restore();
    window.focus();
  };

  app.on("second-instance", (_event, argv) => {
    if (wantsQuit(argv)) {
      logger.info("app", "saindo a pedido do instalador");
      quitting = true;
      app.quit();
      return;
    }
    showWindow();
  });

  app.on("before-quit", (event) => {
    quitting = true;
    quitAsked = true;
    relay?.closeAll();
    agentHistory?.flush();
    // Só solta os canais: os agentes continuam rodando nas janelas deles, e o app os acha de novo ao reabrir.
    localAgents?.closeAll();
    // O escritório deste computador desliga antes de o app sair (o servidor fecha o banco e solta a porta); depois, sai de
    // vez. Desligado, espera assim mesmo: uma queda logo antes deixa o fechamento da porta no roteador na fila.
    if (host && !hostOff) {
      event.preventDefault();
      if (hostStopping) return;
      hostStopping = true;
      // Teto da saída (#17): um ligar na fila soma a busca do Node, o UPnP, o ready e a conferência antes do desligar. Passado
      // o prazo, o app sai assim mesmo; o servidor filho cai quando o canal com o app fecha.
      let quitTimer: NodeJS.Timeout | undefined;
      const deadline = new Promise<void>((resolve) => {
        quitTimer = setTimeout(() => {
          logger.warn("escritório", `o desligar passou de ${QUIT_DEADLINE_MS / 1000} s; saindo assim mesmo`);
          resolve();
        }, QUIT_DEADLINE_MS);
      });
      void Promise.race([host.turnOff(), deadline])
        .catch((error: unknown) => logger.warn("escritório", withReason("não consegui desligar o escritório ao sair", error)))
        .finally(() => {
          clearTimeout(quitTimer);
          hostOff = true;
          app.quit();
        });
    }
  });

  app.on("web-contents-created", (_e, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    contents.on("will-navigate", (event) => {
      if (event.url.startsWith(PAGE_PREFIX)) return;
      event.preventDefault();
      if (/^https?:\/\//.test(event.url)) void shell.openExternal(event.url);
    });
  });

  await app.whenReady();
  // O idioma (#39): WF_LANG força (os e2e); senão a escolha salva; sem ela, o idioma do Windows. Vem antes de tudo o que fala.
  const forcedLang = process.env.WF_LANG;
  setAppLanguage(isLang(forcedLang) ? forcedLang : pickLanguage(profile.language(), app.getPreferredSystemLanguages()));
  /** Refaz o menu da bandeja no idioma de agora (definido quando a bandeja nasce). */
  let rebuildTrayMenu = (): void => {};
  trustSystemCertificates();
  Menu.setApplicationMenu(null);

  /** O que a pessoa escolheu mostrar (#118); sem escolha, a página não captura nada. */
  const captureGrant = new CaptureGrant(() => Date.now());
  // Só o microfone, para a voz (#89), a tela escolhida (#118) e copiar texto (#170); o resto é negado.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(allowPermission(permission, "mediaTypes" in details ? details.mediaTypes : undefined, details.requestingUrl.startsWith(PAGE_PREFIX), () => screenCapture.permit())),
  );
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin, details) =>
    allowPermission(permission, details.mediaType ? [details.mediaType] : undefined, `${origin.replace(/\/$/, "")}/` === PAGE_PREFIX, () => captureGrant.armed()),
  );

  // Sem chaveiro no Linux o Chromium cai no texto puro; no Windows vale o DPAPI.
  if (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text") safeStorage.setUsePlainTextEncryption(true);
  const box: SecretBox = {
    available: () => safeStorage.isEncryptionAvailable(),
    seal: (plain) => safeStorage.encryptString(plain).toString("base64"),
    open: (sealed) => safeStorage.decryptString(Buffer.from(sealed, "base64")),
  };

  const userData = app.getPath("userData");

  // Instalado: o app usa o próprio Node e uma cópia do servidor e da ponte fora da pasta de instalação (o atualizador troca
  // a instalação, e o Windows não deixa trocar arquivos de um programa rodando). Em desenvolvimento, os do repositório.
  let runtime: Runtime | null = null;
  if (app.isPackaged) {
    app.setAppUserModelId("io.github.vitorhrfranco.workforces");
    const root = runtimeRootDir(process.env, process.platform, userData);
    try {
      const source = packagedSource(process.resourcesPath);
      const startedAt = performance.now();
      runtime = await ensureRuntime(source, root, app.getVersion());
      // Quanto a abertura esperou pelo runtime (a cópia na primeira vez, ou só a conferência): é parte do tempo de instalar (#28).
      logger.info("runtime", `runtime pronto em ${Math.round(performance.now() - startedAt)} ms`);
      void cleanupRuntimes(root, runtime.keep).catch((error: unknown) => logger.warn("runtime", withReason("não consegui limpar o runtime antigo", error)));
      // A pergunta do Firewall já na primeira abertura, e não só na hora de hospedar (#40). O app não espera a resposta.
      const node = runtime.node;
      if (shouldProbeFirewall({ platform: process.platform, packaged: app.isPackaged, env: process.env, askedFor: profile.firewallAskedFor(), node })) {
        void probeFirewall(node).then((ok) => {
          if (ok) profile.setFirewallAskedFor(node);
          else logger.warn("runtime", "não consegui pedir a permissão do Firewall (o Node do app não ouviu na rede)");
        });
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox("WorkForces", tr("app.main.prepareFailed", { root, reason }));
      app.exit(1);
      return;
    }
  }
  const nodePath = (): Promise<string | null> => (runtime ? Promise.resolve(runtime.node) : findNode());

  const mapDir = runtime?.mapDir ?? fileURLToPath(new URL("../../../assets/map", import.meta.url));
  // O escritório deste computador: liga só quando a pessoa pede (abrir o app não liga).
  const officeHost = new Host({
    settings: HostSettingsStore.load(join(userData, "host.json"), logTo("escritório")),
    server: new EmbeddedServer({ log: (message, level) => logTo("escritório", level, "[escritório] ")(message) }),
    portMapper: routerPortMapper(logTo("escritório")),
    findNode: nodePath,
    isPortFree: canListen,
    // Só os testes mudam a primeira porta tentada (vários apps na mesma máquina do CI).
    firstPort: Number(process.env.WF_HOST_FIRST_PORT) || DEFAULT_HOST_PORT,
    addresses: () => listAddresses(),
    confirmLocal: async (url, pin) => (await fetchAnchor(url, pin)).ok,
    entry: runtime?.serverEntry ?? fileURLToPath(new URL("../../server/dist/embedded.js", import.meta.url)),
    mapFile: (design) => join(mapDir, designFile(design)),
    dataDir: join(userData, "office"),
    forgetAccounts: (pin) => appState.forgetHosted(pin),
    // No Windows, o servidor que acabou de sair (ou o antivírus) pode segurar o banco por um instante.
    removeDir: (dir) => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
    emit: (status) => sendToPage("host:status", status),
    log: logTo("escritório"),
  });
  host = officeHost;
  // Reiniciou para atualizar com o escritório ligado: ele volta sozinho, uma vez só (a marca sai antes de religar).
  if (takeResumeMark(userData, app.getVersion()) && officeHost.status().settings) {
    logger.info("escritório", "religando o escritório deste computador depois da atualização");
    void officeHost.turnOn().catch((error: unknown) => logger.warn("escritório", withReason("não consegui religar o escritório depois da atualização", error)));
  }

  const officeStore = OfficeStore.load(join(userData, "offices.json"), box, logTo("app"));
  // Antes do #49 o nome era o de cada conta: quem atualiza o app já com contas recebe o do último escritório usado.
  if (profile.name() === null) {
    const name = initialProfileName(officeStore.list(), officeStore.lastUsed()?.id ?? null);
    if (name !== null) {
      try {
        profile.setName(name);
      } catch (error) {
        mainLog.error("app", "não consegui salvar o nome no perfil", error);
      }
    }
  }
  const appState = new AppState(officeStore, () => officeHost.hostedPin());
  state = appState;

  const { clientDir, preload, sharingPreload } = pageFiles(app.isPackaged, import.meta.url);

  const voiceSocket = new SideSocket(VOICE_LINK, (id, event) => sendToPage("voice:event", id, event));
  const sharingWindow = new SharingWindow({ url: `${PAGE_PREFIX}sharing.html`, preload: sharingPreload }, (byPerson) => screenCapture.stop(byPerson), () =>
    window && !window.isDestroyed() && window.isVisible() && !window.isMinimized() ? window.getContentBounds() : null,
  );
  const screenCapture: ScreenCapture = new ScreenCapture({
    grant: captureGrant,
    socket: new SideSocket(SCREEN_LINK, (id, event) => sendToPage("screen:event", id, event)),
    strip: sharingWindow,
    reloadPage: () => {
      logger.warn("app", "a página capturou a tela por fora da escolha da pessoa: recarregando");
      window?.webContents.reload();
    },
    stopPage: (byPerson) => sendToPage("screen:stop", byPerson),
  });
  let mirrored = false;
  /** `always`: uma captura nova, também quando nada mudou (a página pode ter recarregado). */
  const tellMirror = (always: boolean): void => {
    if (!window || window.isDestroyed() || (!always && screenCapture.shown === null)) return;
    const mirror = isMirror(screenCapture.shown, String(screen.getDisplayMatching(window.getBounds()).id));
    if (mirror === mirrored && !always) return;
    mirrored = mirror;
    sendToPage("screen:mirror", mirror);
  };
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const deny = (): void => callback(null as unknown as Electron.Streams);
    const asked = request.frame === null || !request.frame.url.startsWith(PAGE_PREFIX) ? null : screenCapture.begin();
    // O som só vai se a pessoa marcou.
    if (asked === null || (request.audioRequested && !asked.sound)) return deny();
    const go = ({ id, name }: { id: string; name: string }, display: string | null): void => {
      if (!screenCapture.started(asked.turn, { whole: id.startsWith("screen:"), display })) return deny();
      tellMirror(true);
      callback({ video: { id, name }, ...(request.audioRequested ? { audio: "loopback" } : {}) });
    };
    if (asked.choice !== "system") return go(asked.choice, asked.choice.display);
    // No Wayland, é este pedido que abre a escolha do sistema, e ele só devolve o que a pessoa escolheu lá.
    desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 0, height: 0 } }).then(
      ([source]) => (source ? go(source, source.display_id || null) : deny()),
      () => deny(),
    );
  });
  // O perfil da pessoa no Discord (#161): só com um escritório conectado, e só quantos agentes dela trabalham.
  const discordLog = logTo("discord", "info");
  /** O Discord é procurado de tempo em tempo: a mesma linha não se repete no log. */
  let discordSaid = "";
  /** Só o E2E: o canal do Discord de mentira, com pouca espera. */
  const e2eDiscord = process.env.WF_E2E_DISCORD;
  const discordAt = e2eDiscord ? [e2eDiscord] : discordPaths(process.env, process.platform);
  const presence = new DiscordPresence({
    open: (onClose) =>
      new DiscordIpc({
        clientId: DISCORD_CLIENT_ID,
        paths: discordAt,
        log: (message) => {
          if (message !== discordSaid) discordLog(message);
          discordSaid = message;
        },
        onClose,
      }),
    now: () => Date.now(),
    ...(e2eDiscord ? { gapMs: 100, retryMs: 500 } : {}),
  });
  app.on("will-quit", () => presence.stop());
  let inOffice = false;
  const refreshPresence = (): void => {
    const office = inOffice ? (appState.agentOffice()?.id ?? null) : null;
    presence.update({ on: profile.discord(), office, working: office === null ? 0 : myAgents().filter((agent) => agent.state === "working").length, lang: appLanguage() });
  };
  const socketRelay = new SocketRelay(
    (id, event) => {
      if (event.type === "open") {
        inOffice = true;
        refreshPresence();
      }
      sendToPage("socket:event", id, event);
    },
    (expired) => {
      // Falhar ao gravar o perfil aqui viraria exceção sem dono no processo principal; a sessão já saiu da memória.
      try {
        appState.unauthorized(expired);
      } catch (error) {
        logger.warn("app", withReason("não consegui apagar a sessão guardada", error));
      }
    },
    () => {
      voiceSocket.closeAll();
      screenCapture.stop();
      inOffice = false;
      refreshPresence();
    },
  );
  relay = socketRelay;

  // A conta do escritório aberto trocou de nome (#49): o escritório salvo, os agentes abertos e, no deste computador, o admin.
  const applyRename = (name: string): void => {
    const change = appState.renameCurrent(name);
    if (!change) return;
    agentIds.renameUser(change.urls, change.from, name);
    records.renameUser(change.urls, change.from, name);
    history.renameUser(change.urls, change.from, name);
    if (appState.isHosted(change.officeId)) officeHost.renameHostAccount(change.from, name);
  };

  protocol.handle(
    "app",
    createPageHandler({
      clientDir,
      target: () => {
        const target = appState.target();
        return target !== null && appState.openIsHosted() ? { ...target, officePassword: officeHost.officePassword() } : target;
      },
      onAuth: (change) => {
        // Sem campo de nome (#49), um login que volta com outro nome para o escritório aberto é a mesma conta renomeada
        // (noutro computador, ou uma troca cuja resposta não chegou): a entrada salva e os agentes acompanham.
        const before = appState.current();
        if (change.session !== null && change.userName !== null && before?.id && before.userName !== null && before.userName !== change.userName) applyRename(change.userName);
        appState.applyAuth(change);
        // A primeira conta com que o anfitrião entra no próprio escritório é o admin dele (#42, #46).
        const current = appState.current();
        const hostedPin = officeHost.hostedPin();
        if (change.session !== null && current?.userName && current.id !== null && hostedPin !== null && appState.isHosted(current.id)) officeHost.setHostAccount(current.userName);
      },
      onUnauthorized: () => appState.unauthorized(),
      // A conta trocou de nome (#49): o escritório salvo, os agentes abertos e, no escritório deste computador, o admin.
      onRenamed: (name) => applyRename(name),
    }),
  );

  // Agentes deste computador: as pastas liberadas, os canais locais e o "Chamar agente".
  const folders = FolderStore.load(join(app.getPath("userData"), "agents.json"), logTo("agentes"));
  // Os agentes que este app abriu: "Meus agentes" só conecta aos canais registrados aqui.
  const records = new AgentRecordStore(join(app.getPath("userData"), "local-agents.json"), logTo("agentes"));
  // A identidade do último agente de cada pasta, nome e conta: chamar a pasta de novo volta ao mesmo agente.
  const agentIds = new AgentIdStore(join(app.getPath("userData"), "agent-ids.json"), logTo("agentes"));
  // Histórico local dos agentes (#74): só horários, apelido, pasta, quantas linhas mudaram e quem usou (#172), nunca conteúdo.
  const history = new AgentHistory(join(userData, "agent-history.json"), () => Date.now(), {
    onChange: () => sendToPage("app:historyChanged"),
    log: logTo("agentes"),
  });
  agentHistory = history;
  // Grava o andamento e apaga dias velhos na virada do dia, mesmo sem novos eventos dos agentes.
  const historyTimer = setInterval(() => history.tick(), 60_000);
  historyTimer.unref();
  const lines = new LineCounter({ git: () => findGit(process.env, process.platform), dir: join(userData, "line-count"), log: logTo("agentes") });
  app.on("will-quit", () => {
    clearInterval(historyTimer);
    lines.close();
    history.flush();
  });
  // Quadros e estados só dos agentes da conta aberta (#18): os de outra conta, ou de antes de trocar de conta, não chegam à
  // página, e um agente assistido que deixou de ser da conta para de mandar quadros.
  // O PR dos agentes (#120), pelo `gh` da pessoa; no Windows, com o PATH de agora (ela pode ter instalado com o app aberto).
  const gh = new Gh(async () => {
    const found = findGh(process.env, process.platform);
    if (found !== null || process.platform !== "win32") return found;
    await (await import("./win/system-path.js")).refreshPath();
    return findGh(process.env, process.platform);
  });
  /** Só o E2E apressa a leitura. */
  const prPollMs = Number(process.env.WF_E2E_PR_MS ?? 0);
  const agents: LocalAgents = new LocalAgents({
    dir: channelDir(),
    records,
    readPr: (folder) => gh.read(folder),
    onCiEnd: (agentIds, pr, end) => notifyCi(agentIds, pr, end),
    ...(prPollMs > 0 ? { prWaits: { soon: prPollMs, open: prPollMs, none: prPollMs, confirm: prPollMs } } : {}),
    onState: (agentId, alias, folder, agentState, owner) => {
      history.record(agentId, alias, folder, agentState, owner);
      if (agentState === "working") {
        if (folder !== "") void lines.start(agentId, folder);
        return;
      }
      const at = Date.now();
      void lines.end(agentId).then(({ change, together }) => change && history.addLines(agentId, at, { ...change, together }));
    },
    onUse: (agentId, person) => history.addUse(agentId, person),
    emit: (event) => {
      if (event.type === "changed" || event.type === "status") refreshPresence();
      if (event.type !== "changed" && !knownAgent(event.agentId)) {
        if (event.type === "frame") {
          agents.unwatch(event.agentId);
          watched.delete(event.agentId);
        }
        return;
      }
      if (event.type === "attention") notifyAttention(event.agentId, event.kind);
      sendToPage("agents:event", event);
    },
    log: logTo("agentes"),
    // No Windows, só pipes servidos por um processo deste usuário (#18).
    ...(process.platform === "win32" ? { owner: (path: string) => import("./win/pipe-owner.js").then(({ pipeOwner }) => pipeOwner(path)) } : {}),
  });
  localAgents = agents;

  // O aviso do agente (#72): notificação do sistema, também com o app minimizado ou na bandeja; clicar abre o agente.
  const attentionGate = new AttentionGate();
  /** Notificações de verdade só fora do E2E: lá elas ficam numa lista que o teste lê e "clica". */
  const recordNotifications = process.env.WF_E2E_NOTIFICATIONS === "1";
  /** As notificações na tela: sem uma referência viva, o coletor de lixo leva o objeto e o clique não chega. */
  const shown = new Set<Notification>();
  const notifyAttention = (agentId: string, kind: "done" | "waiting" | null): void => {
    // A preferência e o Ocupado antes do prazo: calado, nada conta para os 30 s de quem religa ou volta.
    if (kind === null || personBusy || !profile.agentAlerts() || attentionGate.decide(agentId, kind, Date.now()) !== "notify") return;
    // Só o apelido e o tipo, nunca o que está no terminal.
    const name = myAgents().find((agent) => agent.agentId === agentId)?.label || tr("agent.unnamed");
    const body = { title: tr(kind === "done" ? "agent.done" : "agent.waiting", { name }), body: tr("agent.alertBody") };
    const click = (): void => {
      showWindow();
      sendToPage("agents:event", { type: "focus", agentId });
    };
    showNotification(body, click);
  };
  /** O CI do PR acabou (#120): uma notificação por PR, não por agente, só para chamar. O resultado aparece na página, ao entrar nela. */
  const notifyCi = (agentIds: string[], pr: LocalPullRequest, end: CiEnd): void => {
    const agentId = agentIds.find(knownAgent);
    if (agentId === undefined || personBusy || !profile.agentAlerts()) return;
    if (window && !window.isDestroyed() && !window.isFocused()) window.flashFrame(true);
    sendToPage("agents:event", { type: "ciEnd", agentId, number: pr.number, end });
    showNotification({ title: tr("pr.ciEnded", { number: pr.number }), body: `${cleanNotificationText(pr.title, 100)}\n${tr("nudge.body")}` }, showWindow);
  };
  const showNotification = (body: { title: string; body: string }, click: () => void): void => {
    if (recordNotifications) {
      const marks = globalThis as unknown as { __wfNotifications?: { title: string; click(): void }[] };
      (marks.__wfNotifications ??= []).push({ title: body.title, click });
      return;
    }
    if (!Notification.isSupported()) return;
    const notification = new Notification({ ...body, icon: nativeImage.createFromPath(join(clientDir, "brand", "logo-48.png")) });
    shown.add(notification);
    const forget = (): void => {
      shown.delete(notification);
    };
    notification.on("click", () => {
      forget();
      click();
    });
    notification.on("close", forget);
    notification.on("failed", forget);
    notification.show();
  };
  void agents.scan();

  // O invólucro roda no Node do app (instalado) ou do sistema (desenvolvimento); o caminho do cli.js identifica os agentes abertos.
  const cliPath = runtime?.bridgeCli ?? fileURLToPath(new URL("../../bridge/dist/cli.js", import.meta.url));
  const programInstalled = async (ai: AiId, node: string): Promise<boolean> => hasProgram(node, cliPath, ai);
  const findInstalledAis = async (): Promise<InstalledAis> => {
    if (process.platform === "win32") await (await import("./win/system-path.js")).refreshPath();
    return installedAis(nodePath, programInstalled);
  };
  const launcher = new AgentLauncher({
    platform: process.platform,
    folders,
    isDirectory,
    // Instalado, conta pela pasta do runtime: acha agentes de qualquer versão do app (o nome da IA deixa o servidor de fora).
    countOpenAgents: () => (process.platform === "linux" ? countOpenAgentsLinux(runtime?.root ?? cliPath) : countOpenAgents(runtime?.root ?? cliPath)),
    async openAgents() {
      await agents.scan();
      return agents.openAgents();
    },
    recordedAgentIds: () => records.list().map((record) => record.agentId),
    agentIds,
    findNode: nodePath,
    hasProgram: programInstalled,
    hasConversation: (ai, folder) => hasConversation(ai, folder, homedir(), process.env),
    // O escritório é a foto tirada no pedido (agents:spawn): o token e o endereço do start saem do mesmo, mesmo que o aberto mude.
    async ensureToken(office) {
      const result = await ensureBridgeToken(office, tokenName(hostname()));
      if (result.ok && result.created) {
        try {
          appState.saveBridgeToken(office.id, result.token);
        } catch (error) {
          // O token vale nesta execução; sem gravar, o próximo início cria outro.
          logger.warn("agentes", withReason("não consegui guardar o token da ponte", error));
        }
      }
      return result;
    },
    spawner: process.platform === "linux" ? linuxTerminalSpawner(cliPath) : windowsTerminalSpawner(cliPath),
    async minimize(title) {
      if (process.platform !== "win32") return;
      await import("./win/minimize.js")
        // O foco volta ao app quando o terminal minimizado fica com ele (#54): é aqui que a pessoa acompanha o agente.
        .then(({ minimizeWindow }) => minimizeWindow(title, takeFocusBack))
        .then((done) => {
          // Sem a janela no prazo (ou com erro, já registrado): o roteiro manual separa isso do sucesso.
          if (!done) logger.warn("janela", `não consegui minimizar a janela do agente ${title}`);
        })
        .catch((error: unknown) => logger.warn("janela", withReason("não consegui minimizar a janela do agente", error)));
    },
    // O agente não respondeu (no-answer): o motivo está escrito na janela dele, que volta à tela.
    async onNoAnswer(title) {
      if (process.platform !== "win32") return;
      await import("./win/minimize.js")
        .then(({ restoreWindow }) => restoreWindow(title))
        .then((done) => {
          if (!done) logger.warn("janela", `não consegui restaurar a janela do agente ${title}`);
        })
        .catch((error: unknown) => logger.warn("janela", withReason("não consegui restaurar a janela do agente", error)));
    },
    deliver: (channelId, start, owner) => agents.deliver(channelId, start, owner),
    deliveryBlocker: () => agents.deliveryBlocker(),
    now: () => Date.now(),
    log: logTo("agentes"),
  });

  // IPC: cada handler confere o remetente e os argumentos antes de tocar no estado.
  const handle = (channel: string, fn: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!fromPage(event)) throw new Error("remetente não autorizado");
      return fn(...args);
    });
  };
  const on = (channel: string, fn: (...args: unknown[]) => void): void => {
    ipcMain.on(channel, (event, ...args) => {
      if (fromPage(event)) fn(...args);
    });
  };
  const logsDir = join(app.getPath("userData"), "logs");
  const exportDiagnostic = async (): Promise<void> => {
    try {
      const now = new Date();
      const pad = (n: number): string => String(n).padStart(2, "0");
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
      const options = {
        title: tr("app.main.exportTitle"),
        defaultPath: join(app.getPath("downloads"), `${tr("app.main.exportFile")}-${stamp}.txt`),
        filters: [{ name: tr("app.main.exportFilter"), extensions: ["txt"] }],
      };
      const result = window && !window.isDestroyed() ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return;
      // De que jeito a tela está sendo desenhada (#94): a escolha da pessoa e o que o Chromium conseguiu.
      const gpu = app.getGPUFeatureStatus();
      const gpuLine = `aceleração por GPU: ${profile.gpu() ? "ligada" : "desligada"} nas Configurações · composição ${gpu.gpu_compositing} · webgl2 ${gpu.webgl2}`;
      const body = buildDiagnostic({ header: [versionLine, gpuLine, `gerado em ${now.toISOString()}`], logDir: logsDir, bridgeLog: bridgeLogPath() });
      writeFileSync(result.filePath, body, "utf8");
      shell.showItemInFolder(result.filePath);
    } catch (error) {
      logger.error("app", "não consegui exportar o diagnóstico", error);
      dialog.showErrorBox(tr("app.main.exportFailed"), error instanceof Error ? error.message : String(error));
    }
  };
  const openLogsFolder = async (): Promise<void> => {
    try {
      mkdirSync(logsDir, { recursive: true });
      const failure = await shell.openPath(logsDir);
      if (failure) logger.warn("app", `não consegui abrir a pasta de logs (${failure})`);
    } catch (error) {
      logger.error("app", "não consegui abrir a pasta de logs", error);
    }
  };
  const saveBoardImage = async (raw: unknown): Promise<BoardSaveResult> => {
    const bytes = validateBoardPng(raw);
    if (!bytes) throw new Error("argumento inválido");
    try {
      const options = {
        title: tr("board.saveTitle"),
        defaultPath: join(app.getPath("downloads"), boardImageFilename(tr("board.saveFile"), new Date())),
        filters: [{ name: tr("board.saveFilter"), extensions: ["png"] }],
      };
      const result = window && !window.isDestroyed() ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return { status: "cancelled" };
      writeFileSync(result.filePath, bytes);
      shell.showItemInFolder(result.filePath);
      return { status: "saved" };
    } catch (error) {
      logger.error("app", "não consegui salvar a imagem do quadro", error);
      return { status: "error", error: tr("board.saveFailed") };
    }
  };
  handle("app:exportDiagnostic", () => exportDiagnostic());
  handle("board:saveImage", (bytes) => saveBoardImage(bytes));
  const text = (value: unknown): string => {
    if (!isText(value, MAX_TEXT)) throw new Error("argumento inválido");
    return value;
  };
  // Mudar o escritório aberto derruba o socket do anterior e para de assistir os agentes dele.
  const switching = (arg: unknown, action: (value: string) => AppRoute): AppRoute => {
    const value = text(arg);
    socketRelay.closeAll();
    stopWatching();
    return action(value);
  };

  handle("app:startup", async () => {
    socketRelay.closeAll();
    stopWatching();
    return appState.startup();
  });
  handle("offices:list", () => appState.list());
  handle("offices:current", () => appState.current());
  handle("offices:reachable", async (id) => {
    const wanted = text(id);
    const entry = appState.list().find((office) => office.id === wanted);
    const reach = entry ? appState.reachTarget(wanted) : null;
    if (!reach) return { up: false, name: null, occupancy: null };
    const result = await checkReachable(reach.url, officeFetch(reach.anchor), reach.session);
    // Fora do ar não diz nada sobre o nome: o salvo fica.
    if (result.up) appState.saveName(wanted, result.name);
    return result;
  });
  handle("offices:open", (id) => switching(id, (value) => appState.open(value)));
  // Entrar num escritório (#42): o certificado é confiado na primeira conexão antes de abrir a tela de entrar.
  handle("offices:add", async (address) => {
    const value = text(address);
    const parsed = parseOfficeAddress(value);
    if ("error" in parsed) return { page: "launcher", notice: parsed.error } satisfies AppRoute;
    const trusted = await trustOnFirstUse(parsed.url);
    if (!trusted.ok) {
      const host = new URL(parsed.url).host;
      return { page: "launcher", notice: tr(trusted.error === "bad-anchor" ? "app.join.badAnchor" : "app.join.unreachable", { host }) } satisfies AppRoute;
    }
    return switching(value, (wanted) => appState.add(wanted, { pin: trusted.pin, anchor: trusted.anchor }));
  });
  handle("offices:forget", (id) => {
    const wanted = text(id);
    socketRelay.closeAll();
    stopWatching();
    appState.forget(wanted);
  });
  handle("offices:changeAddress", (id, address) => {
    const wantedId = text(id);
    const wantedAddress = text(address);
    const wasOpen = appState.current()?.id === wantedId;
    const result = appState.changeAddress(wantedId, wantedAddress);
    // Só uma troca aceita do escritório aberto fecha a conexão dele; uma recusada não mexe em nada (#17).
    if (result.ok && wasOpen) {
      socketRelay.closeAll();
      stopWatching();
    }
    return result;
  });

  // O escritório deste computador: a página escolhe, liga, entra e desliga. O status não leva o pino nem a senha do escritório.
  handle("host:status", () => officeHost.status());
  handle("host:configure", async (input): Promise<HostConfigResult> => {
    const parsed = HostSettingsInput.safeParse(input);
    // O nome é conferido pelo Host (a mensagem é dele); o resto, só a própria página monta.
    if (!parsed.success) throw new Error("argumento inválido");
    // Saindo, o escritório está desligando: nada aqui pode religá-lo depois do desligar da saída.
    if (quitting) return { ok: false, error: tr("app.main.quitting") };
    const before = officeHost.localUrl();
    const result = await officeHost.configure(parsed.data);
    const after = officeHost.localUrl();
    const hosted = appState.findHosted();
    // A entrada do anfitrião aponta para 127.0.0.1 na porta: porta nova, endereço novo, mantendo conta e pino.
    if (result.ok && hosted !== null && after !== null && after !== before) {
      socketRelay.closeAll();
      stopWatching();
      const change = appState.changeAddress(hosted, after);
      if (!change.ok) logger.warn("escritório", `não consegui trocar o endereço do escritório deste computador (${change.error})`);
    }
    return result;
  });
  const FIREWALL_PROBLEM = { denied: "permissão negada", failed: "a regra não foi criada", unknown: "não consegui ler as regras" } as const;
  /**
   * Antes de ligar, pede a permissão do Firewall se ela faltar (#50): a cada hospedar, até liberar. Negar não impede de ligar.
   * Com o escritório já no ar ("Entrar"), não pergunta.
   */
  let askingFirewall: Promise<void> | null = null;
  const askFirewall = (): Promise<void> => {
    if (runtime === null || !shouldAskFirewall({ platform: process.platform, packaged: app.isPackaged, env: process.env })) return Promise.resolve();
    if (officeHost.status().state !== "off") return Promise.resolve();
    const node = runtime.node;
    // Um segundo "Ligar e entrar" durante a espera usa o mesmo pedido, e não abre outro.
    askingFirewall ??= ensureFirewall(node, () => officeHost.setAskingFirewall(true))
      .then((outcome) => {
        if (outcome === "granted") logger.info("escritório", "Firewall do Windows liberado para o escritório");
        else if (outcome !== "already") logger.warn("escritório", `o Firewall do Windows pode barrar os convidados (${FIREWALL_PROBLEM[outcome]})`);
      })
      .finally(() => {
        askingFirewall = null;
        officeHost.setAskingFirewall(false);
      });
    return askingFirewall;
  };
  /** Liga (pelo `turnOn` ou pelo "Usar outra porta") e abre o escritório deste computador como o anfitrião. */
  const enterHosted = async (turnOn: () => Promise<HostTurnOn>): Promise<AppRoute> => {
    // Um "Ligar e entrar" no meio da saída religaria o servidor depois do desligar, e o app sairia com ele no ar.
    if (quitting) return { page: "launcher" };
    await askFirewall();
    // O pedido do Windows pode ficar minutos na tela: a pessoa pode ter saído do app ou entrado em outro escritório.
    if (quitting) return { page: "launcher" };
    socketRelay.closeAll();
    stopWatching();
    const on = await turnOn();
    if (!on.ok) return { page: "launcher", notice: on.error };
    const localUrl = officeHost.localUrl()!; // ligado, o escritório existe
    // Porta nova pelo "Usar outra porta": a entrada do anfitrião passa para o endereço novo, com a mesma conta e pino.
    const moveError = appState.followHostedUrl(localUrl);
    if (moveError !== null) logger.warn("escritório", `não consegui trocar o endereço do escritório deste computador (${moveError})`);
    // Ligou na planta de antes (#126): o motivo aparece na tela inicial, e a pessoa entra quando quiser.
    if (on.notice !== undefined) return { page: "launcher", notice: on.notice };
    const hosted = appState.findHosted();
    if (hosted !== null) return appState.open(hosted);
    // Sem entrada salva: a tela de entrar no próprio escritório (a conta nasce ali, na primeira vez).
    return appState.openPending(localUrl, on.pin, on.anchor);
  };
  handle("host:enter", () => enterHosted(() => officeHost.turnOn()));
  handle("host:useAnotherPort", () => enterHosted(() => officeHost.useAnotherPort()));
  handle("host:stop", async () => {
    await officeHost.turnOff();
    const localUrl = officeHost.localUrl();
    // O escritório aberto era o deste computador (salvo ou ainda na tela de entrar): ele saiu do ar.
    if (localUrl !== null && appState.current()?.url === localUrl) {
      socketRelay.closeAll();
      stopWatching();
      appState.close();
      sendToPage("app:route", { page: "launcher" } satisfies AppRoute);
    }
    return officeHost.status();
  });

  // Apagar o escritório deste computador (#164): a página já confirmou. Os agentes abertos nele continuam abertos.
  handle("host:remove", async (): Promise<HostConfigResult> => {
    if (quitting) return { ok: false, error: tr("app.main.quitting") };
    if (appState.openIsHosted()) {
      socketRelay.closeAll();
      stopWatching();
      appState.close();
    }
    const removed = await officeHost.remove();
    if (!removed.ok) return removed;
    logger.info("escritório", "o escritório deste computador foi apagado");
    return { ok: true, status: officeHost.status() };
  });

  // Menção no chat com a janela fora de foco: pisca na barra de tarefas até a pessoa voltar (#61).
  on("app:attentionRequest", () => {
    if (!personBusy && window && !window.isDestroyed() && !window.isFocused()) window.flashFrame(true);
  });
  // Cutucaram a pessoa (#107), a convidaram para uma reunião (#122) ou bateram na porta da dela (#123) com a janela fora de foco: pisca e notifica; clicar abre o app.
  const notifyCall = (title: "nudge.received" | "meeting.received" | "knock.received", from: unknown): boolean => {
    if (personBusy || typeof from !== "string" || !window || window.isDestroyed()) return false;
    // Escondida ou minimizada, a janela pode ainda se dizer em foco.
    if (window.isVisible() && !window.isMinimized() && window.isFocused()) return false;
    // O nome é de outra pessoa: uma linha curta de texto.
    const name = cleanNotificationText(from, 40);
    window.flashFrame(true);
    showNotification({ title: tr(title, { name }), body: tr("nudge.body") }, showWindow);
    return true;
  };
  const notifySchedule = (payload: unknown): boolean => {
    if (personBusy || !window || window.isDestroyed()) return false;
    if (window.isVisible() && !window.isMinimized() && window.isFocused()) return false;
    const title = formatScheduleNotification(payload);
    if (title === null) return false;
    window.flashFrame(true);
    showNotification({ title, body: tr("nudge.body") }, showWindow);
    return true;
  };
  handle("app:nudged", (from) => notifyCall("nudge.received", from));
  handle("app:meetingInvited", (from) => notifyCall("meeting.received", from));
  handle("app:knocked", (from) => notifyCall("knock.received", from));
  handle("app:scheduleAlert", (payload) => notifySchedule(payload));
  on("app:attentionBusy", (busy) => {
    personBusy = busy === true;
  });

  // Os erros da página (só de ida): o portão limita quantos e de que tamanho, para uma página em laço não encher o disco.
  const pageLog = new PageLogGate();
  on("app:pageLog", (message) => {
    const text = pageLog.accept(message);
    if (text !== null) logger.error("página", text);
  });

  on("socket:open", (id) => {
    if (isSocketId(id)) socketRelay.open(id, appState.target());
  });
  on("socket:send", (id, payload) => {
    if (isSocketId(id) && isText(payload, MAX_SOCKET_TEXT)) socketRelay.send(id, payload);
  });
  on("socket:close", (id, code) => {
    if (isSocketId(id) && typeof code === "number" && Number.isInteger(code)) socketRelay.close(id, code);
  });

  // A voz (#89): uma segunda conexão com o escritório aberto.
  on("voice:open", (id) => {
    if (isSocketId(id)) voiceSocket.open(id, appState.target());
  });
  on("voice:send", (id, packet) => {
    if (isSocketId(id) && packet instanceof Uint8Array) voiceSocket.send(id, packet);
  });
  on("voice:close", (id) => {
    if (isSocketId(id)) voiceSocket.close(id);
  });

  // A tela compartilhada (#118): a lista e as miniaturas não saem deste computador, nem vão para o log.
  const systemPicks = asksSystem(process.platform, process.env);
  let offered = new Map<string, { name: string; display: string | null }>();
  handle("screen:picker", () => (systemPicks ? "system" : "list"));
  handle("screen:sources", async () => {
    if (systemPicks) return [];
    const raw = await desktopCapturer.getSources({ types: ["window", "screen"], thumbnailSize: THUMBNAIL });
    const own = [window && !window.isDestroyed() ? window.getMediaSourceId() : null, sharingWindow.sourceId()];
    const sources = listSources(raw, own.filter((id) => id !== null));
    const displays = new Map(raw.map((source) => [source.id, source.display_id || null]));
    offered = new Map(sources.map(({ id, name, kind }) => [id, { name, display: kind === "screen" ? (displays.get(id) ?? null) : null }]));
    return sources;
  });
  const soundReady = hasSound(process.platform, release());
  handle("screen:hasSound", () => soundReady);
  handle("screen:choose", (id, sound) => {
    if (sound !== false && !(sound === true && soundReady)) return false;
    if (id === null && systemPicks) captureGrant.arm("system", sound);
    else if (typeof id === "string" && offered.has(id)) {
      captureGrant.arm({ id, ...offered.get(id)! }, sound);
      // A lista vale para uma escolha: a próxima passa de novo pela nossa janela.
      offered = new Map();
    } else return false;
    return true;
  });
  on("screen:sharing", (viewers) => {
    if (viewers === null) screenCapture.ended();
    else if (typeof viewers === "number" && Number.isInteger(viewers) && viewers >= 0) screenCapture.viewers(viewers);
  });
  on("screen:open", (id) => {
    if (isSocketId(id)) screenCapture.open(id, appState.target());
  });
  on("screen:send", (id, packet) => {
    if (isSocketId(id) && packet instanceof Uint8Array) screenCapture.send(id, packet);
  });
  on("screen:close", (id) => {
    if (isSocketId(id)) screenCapture.close(id);
  });
  on("voice:micSettings", () => {
    if (process.platform === "win32") void shell.openExternal("ms-settings:privacy-microphone").catch(() => {});
  });

  // Agentes: só os que este app abriu para a conta aberta (escritório salvo e nome), que ele já achou pelo canal local.
  const myAgents = (): LocalAgentInfo[] => {
    const office = appState.agentOffice();
    return office === null ? [] : agents.list(office.urls, office.userName, office.pin);
  };
  const knownAgent = (agentId: unknown): agentId is string => isAgentId(agentId) && myAgents().some((agent) => agent.agentId === agentId);
  handle("agents:spawn", (alias) => {
    if (!isAlias(alias)) throw new Error("argumento inválido");
    return launcher.spawn(alias, "claude", appState.agentOffice());
  });
  // "Chamar agente" pelo seletor de pastas (spec 12): o caminho sai do seletor nativo, aqui, e não vai para a página por aqui.
  // A exceção é o histórico (#74), que mostra a pasta de cada agente da conta aberta (decisão do plano).
  const pickAndSpawn = makePickAndSpawn({
    office: () => appState.agentOffice(),
    async pick(defaultPath) {
      const options: Electron.OpenDialogOptions = { title: tr("app.main.pickFolderTitle"), properties: ["openDirectory"], ...(defaultPath ? { defaultPath } : {}) };
      const picked = window && !window.isDestroyed() ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
      return picked.canceled ? null : (picked.filePaths[0] ?? null);
    },
    folders,
    inUse: (path) => agents.openAgents().some((agent) => agent.folder !== null && folderKey(agent.folder, process.platform) === folderKey(path, process.platform)),
    spawn: (alias, ai, office) => launcher.spawn(alias, ai, office),
    now: () => Date.now(),
    canSpawn: (ai) => launcher.canSpawn(ai),
  });
  handle("agents:pickAndSpawn", (ai) => pickAndSpawn(ai));
  handle("agents:installed", () => findInstalledAis());
  handle("agents:list", async () => {
    await agents.scan();
    return myAgents();
  });
  on("agents:seen", (agentId) => {
    if (knownAgent(agentId)) agents.seen(agentId);
  });
  on("agents:watch", (agentId) => {
    if (!knownAgent(agentId)) return;
    agents.watch(agentId);
    watched.add(agentId);
  });
  // Parar de assistir não faz mal: vale para qualquer agente, também de outro escritório.
  on("agents:unwatch", (agentId) => {
    if (!isAgentId(agentId)) return;
    agents.unwatch(agentId);
    watched.delete(agentId);
  });
  // Deixar um colega digitar (#73): a permissão nasce aqui, vai à ponte pelo canal local e da ponte ao servidor.
  on("agents:share", (agentId, userId, name, appearance) => {
    if (!knownAgent(agentId)) return;
    if (userId !== null && (typeof userId !== "number" || !Number.isInteger(userId) || userId < 1)) return;
    agents.share(agentId, userId as number | null, typeof name === "string" && name.length <= 64 ? name : undefined, parseAppearance(appearance) ?? undefined);
  });
  // Renomear e encerrar (#83): só os agentes desta conta neste computador.
  handle("agents:rename", (agentId, label) => {
    const name = AgentLabel.safeParse(label);
    if (!knownAgent(agentId) || !name.success || !agents.rename(agentId, name.data)) return false;
    agentIds.rename(agentId, name.data);
    return true;
  });
  // A cota da IA (#92): só para o dono, e só até a página dele; não vai ao escritório nem aos logs.
  handle("agents:quota", async (agentId) => {
    // Um agente que este app ainda não achou pode já estar no mapa: procura antes de dizer que não é daqui.
    if (isAgentId(agentId) && !knownAgent(agentId)) await agents.scan();
    return knownAgent(agentId) ? agents.quota(agentId) : null;
  });
  handle("agents:stop", (agentId) => knownAgent(agentId) && agents.stop(agentId));
  handle("agents:ghState", () => gh.state());
  // Juntar e aprovar (#120): a página já confirmou com a pessoa. Aqui, só vale o PR que o app leu, no commit que ela viu.
  handle("agents:mergePr", async (agentId, url, head) => {
    if (!knownAgent(agentId)) return { ok: false, reason: "changed" };
    const pr = agents.pr(agentId);
    if (!pr || pr.url !== url || pr.head !== head || pr.draft) return { ok: false, reason: "changed" };
    const result = await gh.merge(pr.url, pr.head);
    agents.refreshPr(agentId);
    return result;
  });
  handle("agents:approvePr", (url) => {
    if (typeof url !== "string" || parsePrUrl(url) === null) throw new Error("argumento inválido");
    return gh.approve(url);
  });
  on("agents:input", (agentId, data, paste) => {
    if (!knownAgent(agentId) || !isInput(data)) return;
    // Parte de uma colagem (#19): só os quatro valores conhecidos; outro valor é digitação comum.
    const part = PastePart.safeParse(paste);
    agents.input(agentId, data, part.success ? part.data : undefined);
  });
  on("agents:mouse", (agentId, mouse) => {
    const action = TerminalMouse.safeParse(mouse);
    if (knownAgent(agentId) && action.success) agents.mouse(agentId, action.data);
  });

  // A janela mostra a caneca do logo; a bandeja continua com o robô.
  const windowIcon = nativeImage.createFromPath(join(clientDir, "brand", "logo-48.png"));
  const trayIcon = nativeImage.createFromPath(join(clientDir, "sprites", "robot.png")).crop({ x: 0, y: 0, width: 24, height: 28 });

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    title: "WorkForces",
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window = win;
  // ERR_ABORTED é a carga interrompida por outra (um F5 no meio, em desenvolvimento): a nova continua, e o app fica (#19).
  win.loadURL(PAGE_PREFIX).catch((error: unknown) => {
    if ((error as { code?: unknown }).code === "ERR_ABORTED") return;
    fail(error);
  });
  win.once("ready-to-show", () => win.show());
  win.on("focus", () => win.flashFrame(false));
  // A página recarregou: ela começa Disponível (#106).
  win.webContents.on("did-navigate", () => {
    personBusy = false;
    screenCapture.stop();
  });
  win.webContents.on("render-process-gone", () => screenCapture.stop());
  // A janela sumiu da tela (minimizada ou fechada na bandeja) ou voltou: a página fica ausente ou disponível (#60).
  const windowHidden = (): void => sendToPage("app:windowHidden", win.isMinimized() || !win.isVisible());
  win.on("minimize", windowHidden);
  win.on("hide", windowHidden);
  win.on("restore", windowHidden);
  win.on("show", windowHidden);
  for (const event of ["move", "resize", "minimize", "hide", "restore", "show"] as const) win.on(event as "move", () => sharingWindow.appMoved());
  for (const event of ["move", "restore", "show"] as const) win.on(event as "move", () => tellMirror(false));
  win.on("focus", () => sendToPage("app:windowFocus", true));
  win.on("blur", () => sendToPage("app:windowFocus", false));
  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
  });
  if (!app.isPackaged) {
    win.webContents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown") return;
      if (input.key === "F5") {
        event.preventDefault();
        win.webContents.reload();
      } else if (input.key === "F12") {
        event.preventDefault();
        win.webContents.toggleDevTools();
      }
    });
  }

  // Atualização automática: só instalado (o `autoUpdater` só é tocado aqui, então em desenvolvimento e no E2E nem nasce).
  const updatesEnabled = app.isPackaged && !process.env.WF_NO_UPDATE;
  const inert: Updater = { autoDownload: false, autoInstallOnAppQuit: false, checkForUpdates: () => Promise.resolve(null), downloadUpdate: () => Promise.resolve(null), quitAndInstall: () => {}, on: () => undefined };
  const updater: Updater = updatesEnabled ? electronUpdater.autoUpdater : inert;
  if (updatesEnabled && process.env.WF_UPDATE_URL) {
    const feed = updateFeed(process.env);
    if (feed) electronUpdater.autoUpdater.setFeedURL(feed);
    else logger.warn("atualização", "WF_UPDATE_URL ignorado: só vale http em 127.0.0.1 ou localhost");
  }
  const updates = startUpdates({
    updater,
    enabled: updatesEnabled,
    download: !process.env.WF_UPDATE_NO_DOWNLOAD,
    notify: (status) => sendToPage("app:update", status),
    restart: () => void restartForUpdate(),
    dropConnections: () => void electronUpdater.autoUpdater.netSession.closeAllConnections().catch(() => {}),
    log: (message, level) => logTo("atualização", level ?? "warn", "atualização: ")(message),
  });
  app.on("will-quit", updates.stop);
  win.on("focus", () => updates.check());
  // O perfil local: uma aparência só, para todos os escritórios (mandá-la ao escritório aberto é com a página), e o idioma.
  handle("app:languageGet", () => appLanguage());
  handle("app:languageSet", (value) => {
    if (!isLang(value)) throw new Error("argumento inválido");
    // Vale na hora mesmo se o perfil não grava (disco recusando): só a próxima abertura volta ao idioma de antes.
    setAppLanguage(value);
    rebuildTrayMenu();
    refreshPresence();
    sendToPage("app:languageChanged", value);
    try {
      profile.setLanguage(value);
    } catch (error) {
      mainLog.error("app", "não consegui salvar o idioma no perfil", error);
    }
    return value;
  });
  handle("app:agentAlertsGet", () => profile.agentAlerts());
  handle("app:agentAlertsSet", (on) => {
    if (typeof on !== "boolean") throw new Error("argumento inválido");
    profile.setAgentAlerts(on);
  });
  handle("app:sharePrsGet", () => profile.sharePrs());
  handle("app:sharePrsSet", (on) => {
    if (typeof on !== "boolean") throw new Error("argumento inválido");
    profile.setSharePrs(on);
  });
  handle("app:discordGet", () => profile.discord());
  handle("app:discordSet", (on) => {
    if (typeof on !== "boolean") throw new Error("argumento inválido");
    profile.setDiscord(on);
    refreshPresence();
  });
  handle("app:discordAsk", async () => !profile.discordChosen() && (await discordOpen(discordAt)));
  handle("app:animationsGet", () => profile.animations());
  handle("app:animationsSet", (on) => {
    if (typeof on !== "boolean") throw new Error("argumento inválido");
    profile.setAnimations(on);
  });
  handle("app:zoomGet", () => profile.zoom());
  handle("app:zoomSet", (zoom) => {
    if (typeof zoom !== "number" || !Number.isFinite(zoom)) throw new Error("argumento inválido");
    profile.setZoom(zoom);
  });
  handle("app:gpuGet", () => profile.gpu());
  handle("app:gpuSet", (on) => {
    if (typeof on !== "boolean") throw new Error("argumento inválido");
    profile.setGpu(on);
  });
  handle("app:soundsGet", () => profile.sounds());
  const soundPrefs = (value: unknown): SoundPrefs => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("argumento inválido");
    const { on, volume } = value as { on?: unknown; volume?: unknown };
    if (typeof on !== "boolean" || typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error("argumento inválido");
    return { on, volume };
  };
  handle("app:soundsSet", (value) => profile.setSounds(soundPrefs(value)));
  handle("app:musicGet", () => profile.music());
  handle("app:musicSet", (value) => profile.setMusic(soundPrefs(value)));
  handle("app:voiceGet", () => profile.voice());
  handle("app:voiceSet", (value) => {
    if (typeof value !== "object" || value === null) throw new Error("argumento inválido");
    profile.setVoice(parseVoicePrefs(value));
  });
  handle("app:appearanceGet", () => profile.appearance());
  handle("app:appearanceSet", (value) => {
    const parsed = Appearance.safeParse(value);
    if (!parsed.success) return { ok: false, error: tr("app.main.invalidAppearance") };
    profile.setAppearance(parsed.data);
    return { ok: true };
  });
  handle("app:deskStyleGet", () => profile.deskStyle());
  handle("app:deskStyleSet", (value) => {
    const parsed = DeskStyle.safeParse(value);
    if (!parsed.success) return { ok: false, error: tr("app.main.invalidDeskStyle") };
    profile.setDeskStyle(parsed.data);
    return { ok: true };
  });
  handle("app:robotStyleGet", () => profile.robotStyle());
  handle("app:robotStyleSet", (value) => {
    const parsed = RobotStyle.safeParse(value);
    if (!parsed.success) return { ok: false, error: tr("app.main.invalidRobotStyle") };
    profile.setRobotStyle(parsed.data);
    return { ok: true };
  });
  // A página vê só o histórico da conta aberta, com a mesma regra do `agents.list` (escritório, nome e pino).
  const historyOfAccount = (owner: HistoryOwner | undefined): boolean => ownerMatches(owner, appState.agentOffice());
  handle("app:historyGet", (day) => {
    if (typeof day !== "string" || !DAY_KEY.test(day)) throw new Error("argumento inválido");
    return history.day(day, historyOfAccount);
  });
  handle("app:historyDays", () => history.days(historyOfAccount));
  handle("app:nameGet", () => profile.name());
  handle("app:nameSet", (value) => {
    const parsed = typeof value === "string" ? RenameRequest.safeParse({ name: value }) : null;
    if (!parsed?.success) return { ok: false, error: tr("server.bad-name") };
    profile.setName(parsed.data.name);
    return { ok: true };
  });
  // As novidades da versão (#137): a página pergunta antes do "app:startup", que já abre o último escritório.
  const newsSeen = (): void => {
    try {
      profile.setNewsSeen(app.getVersion());
    } catch (error) {
      mainLog.error("app", "não consegui salvar no perfil a versão das novidades vistas", error);
    }
  };
  handle("app:newsPending", () => {
    // A mesma regra da página para abrir no Personalizar. Quem acabou de instalar só vê as novidades da próxima versão.
    const firstTime = profile.name() === null || profile.appearance() === null;
    if (firstTime) newsSeen();
    return pendingNews({ newsSeen: profile.newsSeen(), firstTime }, app.getVersion());
  });
  handle("app:newsSeen", () => newsSeen());
  handle("app:updateStatus", () => updates.status());
  handle("app:updateInstall", () => updates.install());
  on("app:updateCheck", () => updates.check());
  /** A versão nova está no disco, e a pessoa pediu: fecha, instala e reabre. */
  const restartForUpdate = async (): Promise<void> => {
    if (quitting) return;
    quitting = true;
    const wasOn = host?.status().state === "on";
    // O escritório deste computador desliga antes, como na saída; `hostOff` evita que o `before-quit` espere de novo.
    // Estava ligado: a marca o religa na abertura da versão nova.
    if (wasOn) writeResumeMark(userData, app.getVersion());
    if (host && !hostOff && !hostStopping) {
      hostStopping = true;
      await host.turnOff().catch((error: unknown) => logger.warn("escritório", withReason("não consegui desligar o escritório ao atualizar", error)));
    }
    hostOff = true;
    restartToUpdate({
      quitAndInstall: () => updater.quitAndInstall(true, true),
      quitRequested: () => quitAsked,
      // Sair foi pedido no meio do reinício (o before-quit esperava o instalador): sai sem religar nada.
      quit: () => {
        logger.error("atualização", "o instalador da versão nova não abriu; saindo, como foi pedido");
        app.quit();
      },
      // O electron-updater não saiu: o app volta a funcionar como antes (e o escritório, se estava ligado, religa).
      onFailed: () => {
        logger.error("atualização", "o instalador da versão nova não abriu: o app continua nesta versão");
        quitting = false;
        hostOff = false;
        hostStopping = false;
        takeResumeMark(userData, app.getVersion());
        if (wasOn) void host?.turnOn().catch((error: unknown) => logger.warn("escritório", withReason("não consegui religar o escritório", error)));
        updates.restartFailed();
      },
    });
  };

  // O koffi (minimizar a janela do agente) carrega uma vez ao abrir: o log diz se o app instalado o tem de pé.
  if (process.platform === "win32") {
    void import("./win/minimize.js").then(
      async ({ probeKoffi }) => {
        if (await probeKoffi()) logger.info("janela", "koffi carregado");
      },
      (error: unknown) => logger.warn("janela", withReason("koffi não carregou", error)),
    );
  }

  tray = new Tray(trayIcon.resize({ height: 16 }));
  tray.setToolTip("WorkForces");
  rebuildTrayMenu = () =>
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: tr("app.tray.open"), click: showWindow },
        { label: tr("app.tray.export"), click: () => void exportDiagnostic() },
        { label: tr("app.tray.logs"), click: () => void openLogsFolder() },
        { type: "separator" },
        {
          label: tr("app.tray.quit"),
          click: () => {
            quitting = true;
            app.quit();
          },
        },
      ]),
    );
  rebuildTrayMenu();
  tray.on("click", showWindow);
}
