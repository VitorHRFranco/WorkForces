import { mainLog, withReason } from "../log/main-log.js";

/**
 * SW_MINIMIZE: minimiza e ativa a próxima janela da pilha, que é a de quem estava na frente antes de o terminal abrir (o
 * app, logo depois de escolher a pasta). O SW_SHOWMINNOACTIVE deixava a janela minimizada ativa, com o foco nela (#54).
 * Uma janela que não está ativa é só minimizada: o foco de quem já foi para outro programa não muda.
 */
const SW_MINIMIZE = 6;
/** SW_RESTORE: desfaz o minimizar e mostra a janela no tamanho e lugar de antes. */
const SW_RESTORE = 9;
const POLL_MS = 200;
/** Quanto do título é lido; o da janela do agente é bem mais curto. */
const TITLE_CHARS = 512;

/** O que o app usa do `user32.dll`; os testes trocam por uma janela de mentira. */
export interface WindowApi {
  /** A primeira janela de primeiro nível cujo título contém `marker`, ou null. */
  find(marker: string): unknown;
  minimize(hwnd: unknown): void;
  restore(hwnd: unknown): void;
  isMinimized(hwnd: unknown): boolean;
  /** A janela é a ativa (a que recebe o teclado)? Minimizada, ela pode continuar ativa. */
  isForeground(hwnd: unknown): boolean;
}

let loaded: Promise<WindowApi> | null = null;

/** Declara as funções do `user32.dll` uma vez só: o koffi recusa um segundo tipo com o mesmo nome. */
function user32(): Promise<WindowApi> {
  loaded ??= load();
  return loaded;
}

/** Carrega o koffi e o user32.dll pelo mesmo caminho do minimizar: é o que o app instalado prova ao abrir. */
export async function probeKoffi(): Promise<boolean> {
  try {
    await user32();
    return true;
  } catch (error) {
    mainLog.warn("janela", withReason("koffi não carregou", error));
    return false;
  }
}

async function load(): Promise<WindowApi> {
  const { default: koffi } = await import("koffi");
  const lib = koffi.load("user32.dll");
  koffi.pointer("HWND", koffi.opaque());
  // BOOL do Win32 é int; o LPARAM tem a largura de um ponteiro.
  const EnumWindowsProc = koffi.proto("int __stdcall EnumWindowsProc(HWND hwnd, intptr_t lParam)");
  const EnumWindows = lib.func("int __stdcall EnumWindows(EnumWindowsProc *lpEnumFunc, intptr_t lParam)");
  const GetWindowThreadProcessId = lib.func("uint32_t __stdcall GetWindowThreadProcessId(HWND hWnd, _Out_ uint32_t *lpdwProcessId)");
  const GetWindowTextW = lib.func("int __stdcall GetWindowTextW(HWND hWnd, _Out_ uint16_t *lpString, int nMaxCount)");
  const ShowWindow = lib.func("int __stdcall ShowWindow(HWND hWnd, int nCmdShow)");
  const SetForegroundWindow = lib.func("int __stdcall SetForegroundWindow(HWND hWnd)");
  const IsIconic = lib.func("int __stdcall IsIconic(HWND hWnd)");
  const GetForegroundWindow = lib.func("HWND __stdcall GetForegroundWindow()");

  return {
    find(marker) {
      const title = Buffer.alloc(TITLE_CHARS * 2);
      const pid = new Uint32Array(1);
      let found: unknown = null;
      let failure: unknown = null;
      // O EnumWindows só chama de volta enquanto roda; o registro é desfeito logo depois.
      const callback = koffi.register((hwnd: unknown): number => {
        try {
          // Nas janelas do próprio processo o GetWindowTextW manda WM_GETTEXT e pode travar o processo principal do Electron.
          // As do agente são do Windows Terminal; para as de outro processo o título é lido sem mensagem.
          if ((GetWindowThreadProcessId(hwnd, pid) as number) === 0 || pid[0] === process.pid) return 1;
          const length = GetWindowTextW(hwnd, title, TITLE_CHARS) as number;
          if (length > 0 && title.toString("utf16le", 0, length * 2).includes(marker)) {
            found = hwnd;
            return 0; // achou: para de percorrer
          }
          return 1;
        } catch (error) {
          failure = error;
          return 0;
        }
      }, koffi.pointer(EnumWindowsProc));
      try {
        EnumWindows(callback, 0);
      } finally {
        koffi.unregister(callback);
      }
      if (failure !== null) throw failure;
      return found;
    },
    minimize(hwnd) {
      ShowWindow(hwnd, SW_MINIMIZE);
    },
    isMinimized(hwnd) {
      return (IsIconic(hwnd) as number) !== 0;
    },
    isForeground(hwnd) {
      const active = GetForegroundWindow() as unknown;
      return active !== null && koffi.address(active) === koffi.address(hwnd);
    },
    restore(hwnd) {
      ShowWindow(hwnd, SW_RESTORE);
      // O Windows pode recusar trazer para a frente (outro programa com o foco): a janela já está restaurada, e basta.
      try {
        SetForegroundWindow(hwnd);
      } catch {
        // melhor esforço
      }
    },
  };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** O relógio e os prazos da procura e da vigia; os testes passam um relógio de mentira. */
export interface HoldOptions {
  findTimeoutMs: number;
  /** Por quanto tempo, depois de minimizar, o app confere se a janela voltou à tela. */
  watchMs: number;
  pollMs: number;
  /**
   * Traz o app para a frente. Chamado só quando a janela do agente, já minimizada, continua ativa: senão o que a pessoa
   * digitasse iria para o terminal escondido (#54). Quem já foi para outro programa não perde o foco.
   */
  focusApp?: () => void;
  now(): number;
  sleep(ms: number): Promise<void>;
}

/** Quantas vezes, numa vigia, o app tenta tomar o foco de volta da janela do agente. */
const MAX_FOCUS_CALLS = 2;

const REAL_CLOCK = { now: () => Date.now(), sleep };

/** Procura a janela pelo título a cada `pollMs` até o prazo; null se não apareceu. */
async function findWindow(api: WindowApi, marker: string, timeoutMs: number, clock: Pick<HoldOptions, "now" | "sleep" | "pollMs">): Promise<unknown> {
  const deadline = clock.now() + timeoutMs;
  for (;;) {
    const hwnd = api.find(marker);
    if (hwnd !== null) return hwnd;
    const left = deadline - clock.now();
    if (left <= 0) return null;
    await clock.sleep(Math.min(clock.pollMs, left));
  }
}

/**
 * Acha a janela pelo título, minimiza e vigia por `watchMs`: o Windows Terminal (ou o gerenciador de janelas) restaura a
 * janela nova logo depois de ela aparecer, e um minimizar só, cedo, se perde (#54). Se ela voltar, minimiza de novo uma
 * vez só: quem a abrir de propósito depois fica com ela aberta. Se ela, minimizada, ficar com o foco durante a vigia, o
 * foco volta ao app. Devolve se achou a janela.
 */
export async function minimizeAndHold(api: WindowApi, marker: string, options: HoldOptions): Promise<boolean> {
  // Título vazio casaria com qualquer janela.
  if (marker === "") return false;
  const hwnd = await findWindow(api, marker, options.findTimeoutMs, options);
  if (hwnd === null) return false;
  let focusCalls = 0;
  const focusAppIfAgentActive = () => {
    // Até duas vezes: se o Windows recusar o foco, o app não fica piscando a cada conferida.
    if (options.focusApp && focusCalls < MAX_FOCUS_CALLS && api.isForeground(hwnd)) {
      focusCalls++;
      options.focusApp();
    }
  };
  const minimize = () => {
    api.minimize(hwnd);
    focusAppIfAgentActive();
  };
  minimize();
  let minimizedAgain = false;
  const until = options.now() + options.watchMs;
  while (options.now() < until) {
    await options.sleep(Math.min(options.pollMs, until - options.now()));
    if (!api.isMinimized(hwnd)) {
      // Minimiza de novo uma vez só: quem abrir a janela de propósito depois fica com ela aberta.
      if (minimizedAgain) break;
      minimize();
      minimizedAgain = true;
    } else {
      // O Windows Terminal se ativa ao terminar de abrir, já minimizado e depois de o app minimizá-lo (~1 s no app
      // real, #54): o foco do teclado iria para a janela escondida.
      focusAppIfAgentActive();
    }
  }
  return true;
}

/** Quanto tempo a janela do agente é vigiada depois de minimizada (no teste no app instalado, ela voltou em 300 ms). */
const WATCH_MS = 3_000;

/**
 * Minimiza a janela do agente pelo título único (só Windows: o Windows Terminal não tem opção para abrir minimizado) e a
 * mantém minimizada enquanto ela termina de abrir. É melhor esforço: qualquer erro vira `false` e a janela só fica
 * aberta; nunca lança.
 */
export async function minimizeWindow(marker: string, focusApp?: () => void, timeoutMs = 5_000): Promise<boolean> {
  try {
    if (marker === "") return false;
    return await minimizeAndHold(await user32(), marker, { findTimeoutMs: timeoutMs, watchMs: WATCH_MS, pollMs: POLL_MS, focusApp, ...REAL_CLOCK });
  } catch (error) {
    mainLog.warn("janela", withReason("não consegui minimizar a janela do agente; ela fica aberta", error));
    return false;
  }
}

/**
 * Restaura a janela do agente pelo título único e tenta trazê-la para a frente: quando o agente não responde, o motivo
 * (Claude não instalado, erro do invólucro) está escrito nela. Melhor esforço: qualquer erro vira `false`; nunca lança.
 */
export async function restoreWindow(marker: string, timeoutMs = 2_000): Promise<boolean> {
  try {
    if (marker === "") return false;
    const api = await user32();
    const hwnd = await findWindow(api, marker, timeoutMs, { pollMs: POLL_MS, ...REAL_CLOCK });
    if (hwnd === null) return false;
    api.restore(hwnd);
    return true;
  } catch (error) {
    mainLog.warn("janela", withReason("não consegui restaurar a janela do agente", error));
    return false;
  }
}
