import unicode11 from "@xterm/addon-unicode11";
import xtermHeadless from "@xterm/headless";
import type { Terminal } from "@xterm/headless";
import type { MouseTarget } from "./mouse.js";
import { LOOKBACK_ROWS } from "./snapshot.js";

// Pacotes CommonJS: só o default import funciona no ESM do Node.
const { Terminal: HeadlessTerminal } = xtermHeadless;
const { Unicode11Addon } = unicode11;

/**
 * O histórico que quem pode digitar consegue rolar, por agente (#170). Só sai do computador a parte que está na tela rolada,
 * mascarada como o resto. Com 200 colunas, são uns 5 MB.
 */
export const SCROLLBACK_LINES = 2_000;

export interface Headless {
  readonly term: Terminal;
  isCursorVisible(): boolean;
  /** O programa ligou o bracketed paste (CSI ?2004h): colagens vão entre as marcas dele. */
  bracketedPaste(): boolean;
  /** `onParsed` é chamado quando este pedaço já foi interpretado e está na tela. */
  write(data: string, onParsed?: () => void): void;
  /** Resolve quando tudo o que foi escrito até agora já foi interpretado. */
  flush(): Promise<void>;
  /** O que o programa pediu do mouse (#170). */
  mouse(): MouseTarget;
  /** Rola o histórico (negativo = para cima), parando no começo e no fim. */
  scrollBy(lines: number): void;
  scrollToEnd(): void;
  /** Quantas linhas a tela está acima do fim. */
  back(): number;
  /** O programa está no meio de um desenho que pediu para mostrar de uma vez só (CSI ?2026h). */
  synchronized(): boolean;
  resize(cols: number, rows: number): void;
  dispose(): void;
}

export function createHeadless(cols: number, rows: number): Headless {
  const term = new HeadlessTerminal({ cols, rows, scrollback: SCROLLBACK_LINES + LOOKBACK_ROWS, allowProposedApi: true, logLevel: "off" });
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";

  let cursorVisible = true;
  const trackCursor =
    (visible: boolean) =>
    (params: (number | number[])[]): boolean => {
      if (params.includes(25)) cursorVisible = visible;
      return false; // deixa o xterm tratar a sequência normalmente
    };
  term.parser.registerCsiHandler({ prefix: "?", final: "h" }, trackCursor(true));
  term.parser.registerCsiHandler({ prefix: "?", final: "l" }, trackCursor(false));

  // A biblioteca conta que o programa pediu o mouse, mas não em que forma.
  let sgr = false;
  const trackSgr =
    (on: boolean) =>
    (params: (number | number[])[]): boolean => {
      if (params.includes(1006)) sgr = on;
      return false;
    };
  term.parser.registerCsiHandler({ prefix: "?", final: "h" }, trackSgr(true));
  term.parser.registerCsiHandler({ prefix: "?", final: "l" }, trackSgr(false));
  term.parser.registerEscHandler({ final: "c" }, () => {
    sgr = false;
    return false;
  });
  const back = () => term.buffer.active.baseY - term.buffer.active.viewportY;
  /**
   * Depois de tudo o que mexe na tela. As linhas mais antigas são só para o mascaramento: na borda do histórico, um segredo
   * de várias linhas perde a primeira, e o resto não se reconhece mais. E uma tela que chegou ao fim sem ninguém a descer
   * (a janela alargou, o programa limpou o histórico) volta a acompanhar a saída.
   */
  const settle = () => {
    const over = back() - SCROLLBACK_LINES;
    if (over > 0) term.scrollLines(over);
    else if (back() === 0) term.scrollLines(0);
  };

  return {
    term,
    isCursorVisible: () => cursorVisible,
    bracketedPaste: () => term.modes.bracketedPasteMode,
    write: (data, onParsed) =>
      term.write(data, () => {
        settle();
        onParsed?.();
      }),
    flush: () => new Promise<void>((resolve) => term.write("", resolve)),
    mouse: () => ({
      mode: term.modes.mouseTrackingMode,
      sgr,
      alternate: term.buffer.active.type === "alternate",
      appCursor: term.modes.applicationCursorKeysMode,
    }),
    scrollBy: (lines) => {
      term.scrollLines(lines);
      settle();
    },
    scrollToEnd: () => term.scrollLines(back()),
    back,
    synchronized: () => term.modes.synchronizedOutputMode,
    resize: (newCols, newRows) => {
      term.resize(newCols, newRows);
      settle();
    },
    dispose: () => term.dispose(),
  };
}
