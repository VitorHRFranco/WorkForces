import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { UpdateStatus } from "@workforces/protocol";

/** O que o app usa do `autoUpdater` do electron-updater (o de verdade entra pelo main.ts; os testes usam um falso). */
export interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void;
  on(event: "update-available", cb: (info: { version: string }) => void): unknown;
  on(event: "download-progress", cb: (info: { percent: number }) => void): unknown;
  on(event: "error", cb: (error: Error) => void): unknown;
}

export const FIRST_CHECK_MS = 3_000;
export const CHECK_EVERY_MS = 15 * 60 * 1000;
/** Quem mexe nos menus não faz o app verificar mais vezes do que isto. */
export const CHECK_GAP_MS = 5 * 60 * 1000;
/** Quanto um download pode ficar sem receber nada. O electron-updater tem um prazo assim, mas ele não vale com o `net` do Electron. */
export const STALL_MS = 60_000;
/** Quantas vezes o app baixa a mesma versão sem ninguém clicar: um instalador que sempre falha não gasta a internet da pessoa. */
export const AUTO_DOWNLOADS = 3;

export interface UpdateDeps {
  updater: Updater;
  enabled: boolean;
  /** Cada mudança do que a barra do topo mostra. */
  notify(status: UpdateStatus): void;
  /** A versão está no disco, e a pessoa pediu: fechar e instalar. */
  restart(): void;
  /** Derruba os pedidos em andamento do atualizador, que falham como numa queda da internet. */
  dropConnections(): void;
  /** Sem nível é aviso; o começo e o fim de uma verificação que deu certo são rotina (`info`). */
  log(m: string, level?: "info"): void;
  /** `false`: só verifica, sem baixar nem instalar ao sair (o E2E que vai aos Releases de verdade). */
  download?: boolean;
}

export interface Updates {
  status(): UpdateStatus | null;
  /** A pessoa mexeu num menu ou voltou para a janela: verifica, se a última verificação já tem CHECK_GAP_MS. */
  check(): void;
  /** O clique no botão da barra: instala a versão pronta, ou tenta baixar de novo a que falhou. Nos outros estados, nada. */
  install(): void;
  /** O reinício não saiu no prazo: o app continua nesta versão. */
  restartFailed(): void;
  stop(): void;
}

/**
 * Verifica os Releases 3 s depois de abrir, a cada 15 min e quando a pessoa mexe nos menus (#167). A versão achada baixa
 * sozinha, e a barra acompanha; pronta, ela entra no clique ou, sem ele, ao sair do app. Uma verificação que falha (sem
 * internet, proxy, sem Release) só vai ao log; um download que falha aparece na barra, que já mostrava o progresso. O começo e
 * o fim de cada verificação também vão ao log (é por eles que o CI vê a verificação rodar no app instalado).
 */
export function startUpdates(deps: UpdateDeps): Updates {
  if (!deps.enabled) return { status: () => null, check: () => {}, install: () => {}, restartFailed: () => {}, stop: () => {} };

  const { updater, log } = deps;
  const download = deps.download ?? true;
  let status: UpdateStatus | null = null;
  let stopped = false;
  let lastCheck: number | null = null;
  let timer: NodeJS.Timeout;
  /** A última verificação ainda não respondeu. */
  let checking = false;
  let stall: NodeJS.Timeout | undefined;
  /** Quantos downloads da versão de agora começaram sozinhos. */
  let autoDownloads = 0;

  const show = (next: UpdateStatus): void => {
    status = next;
    if (!stopped) deps.notify(next);
  };
  const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

  /** Uma conexão que emudece não dá erro sozinha, e enquanto baixa nada é verificado: sem isto, a barra parava ali para sempre. */
  const watchStall = (): void => {
    clearTimeout(stall);
    if (stopped) return;
    stall = setTimeout(() => {
      log("atualização: o download parou de receber; derrubando a conexão");
      deps.dropConnections();
      watchStall();
    }, STALL_MS);
    stall.unref();
  };
  const startDownload = async (version: string): Promise<void> => {
    show({ version, step: "downloading", percent: 0 });
    watchStall();
    try {
      await updater.downloadUpdate();
      show({ version, step: "ready", percent: 100 });
    } catch (error) {
      log(`atualização: download falhou: ${reason(error)}`);
      show({ version, step: "downloadFailed", percent: status?.percent ?? 0 });
    } finally {
      clearTimeout(stall);
    }
  };

  // Quem baixa é o app, e não o electron-updater: a promessa do download diz quando ele terminou ou falhou.
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = download;
  updater.on("update-available", ({ version }) => {
    if (!download || stopped) return;
    // Uma versão mais nova, achada no meio, fica para a próxima verificação.
    if (status?.step === "downloading" || status?.step === "restarting") return;
    if (status?.version !== version) autoDownloads = 0;
    else if (status.step !== "downloadFailed" || autoDownloads >= AUTO_DOWNLOADS) return;
    autoDownloads++;
    void startDownload(version);
  });
  updater.on("download-progress", (info) => {
    if (status?.step !== "downloading") return;
    watchStall();
    if (!Number.isFinite(info.percent)) return;
    const percent = Math.min(100, Math.max(0, Math.floor(info.percent)));
    if (percent !== status.percent) show({ ...status, percent });
  });
  updater.on("error", (error) => log(`atualização: ${error.message}`));

  const failed = (error: unknown): void => {
    checking = false;
    log(`atualização: verificação falhou: ${reason(error)}`);
  };
  const schedule = (ms: number): void => {
    clearTimeout(timer);
    timer = setTimeout(verify, ms);
    timer.unref();
  };
  const verify = (): void => {
    schedule(CHECK_EVERY_MS);
    if (status?.step === "downloading" || status?.step === "restarting") return;
    lastCheck = Date.now();
    // O electron-updater devolve a verificação que ainda não respondeu: sem derrubar a conexão dela, nenhuma outra sairia.
    if (checking) deps.dropConnections();
    checking = true;
    log("atualização: verificando os Releases", "info");
    // Um erro síncrono do atualizador também não pode derrubar o timer.
    try {
      updater.checkForUpdates().then(() => {
        checking = false;
        log("atualização: verificação terminou", "info");
      }, failed);
    } catch (error) {
      failed(error);
    }
  };
  schedule(FIRST_CHECK_MS);

  return {
    status: () => status,
    check: () => {
      if (!stopped && lastCheck !== null && Date.now() - lastCheck >= CHECK_GAP_MS) verify();
    },
    install: () => {
      if (status?.step === "downloadFailed") void startDownload(status.version);
      else if (status?.step === "ready") {
        show({ ...status, step: "restarting" });
        deps.restart();
      }
    },
    restartFailed: () => {
      if (status?.step === "restarting") show({ ...status, step: "restartFailed" });
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(stall);
    },
  };
}

/**
 * O endereço das atualizações trocado por `WF_UPDATE_URL` (o E2E serve uma versão nova de dentro do runner). Só vale http
 * no próprio computador: qualquer outro valor devolve `null`, e o app continua nos Releases do GitHub.
 */
export function updateFeed(env: NodeJS.ProcessEnv): { provider: "generic"; url: string } | null {
  const raw = env.WF_UPDATE_URL;
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" || (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")) return null;
  if (url.username || url.password) return null;
  return { provider: "generic", url: raw };
}

export const RESTART_TIMEOUT_MS = 15_000;
let restartPending = false;

/**
 * Chama o `quitAndInstall` uma vez. O electron-updater não lança quando não consegue sair: se o processo continua vivo
 * depois do prazo, `onFailed` desfaz o "fechando" e a pessoa pode tentar de novo. Se no meio alguém pediu para sair de
 * verdade (Sair na bandeja, o `--quit` do instalador), a falha não desfaz isso: `quit` sai.
 */
export function restartToUpdate(deps: {
  quitAndInstall(): void;
  onFailed(): void;
  quitRequested(): boolean;
  quit(): void;
  timeoutMs?: number;
}): void {
  if (restartPending) return;
  restartPending = true;
  const timer = setTimeout(() => {
    restartPending = false;
    if (deps.quitRequested()) deps.quit();
    else deps.onFailed();
  }, deps.timeoutMs ?? RESTART_TIMEOUT_MS);
  timer.unref();
  try {
    deps.quitAndInstall();
  } catch {
    // O prazo trata como falha do mesmo jeito.
  }
}

const RESUME_MARK = "religar-escritorio";

/**
 * Marca que o escritório deste computador estava ligado ao reiniciar para atualizar, com a versão de antes: a abertura
 * seguinte o religa só se a versão mudou (um instalador recusado não liga o escritório numa abertura qualquer depois).
 */
export function writeResumeMark(dir: string, version: string): void {
  try {
    writeFileSync(join(dir, RESUME_MARK), version);
  } catch {
    // Sem a marca, o escritório só não religa sozinho.
  }
}

/** Apaga a marca antes de devolver (um erro ao religar não vira um laço); vale só se a versão de agora é outra. */
export function takeResumeMark(dir: string, version: string): boolean {
  const path = join(dir, RESUME_MARK);
  let before: string;
  try {
    before = readFileSync(path, "utf8").trim();
  } catch {
    return false;
  }
  try {
    rmSync(path, { force: true });
  } catch {
    return false;
  }
  return before !== version;
}
