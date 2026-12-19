import unicode11 from "@xterm/addon-unicode11";
import xtermHeadless from "@xterm/headless";
import type { Terminal } from "@xterm/headless";

// Pacotes CommonJS: só o default import funciona no ESM do Node.
const { Terminal: HeadlessTerminal } = xtermHeadless;
const { Unicode11Addon } = unicode11;

/** Histórico existe só para o mascaramento olhar acima da tela; nunca é enviado. */
export const SCROLLBACK_LINES = 100;

export interface Headless {
  readonly term: Terminal;
  isCursorVisible(): boolean;
  /** O programa ligou o bracketed paste (CSI ?2004h): colagens vão entre as marcas dele. */
  bracketedPaste(): boolean;
  /** `onParsed` é chamado quando este pedaço já foi interpretado e está na tela. */
  write(data: string, onParsed?: () => void): void;
  /** Resolve quando tudo o que foi escrito até agora já foi interpretado. */
  flush(): Promise<void>;
  /** O programa está no meio de um desenho que pediu para mostrar de uma vez só (CSI ?2026h). */
  synchronized(): boolean;
  resize(cols: number, rows: number): void;
  dispose(): void;
}

export function createHeadless(cols: number, rows: number): Headless {
  const term = new HeadlessTerminal({ cols, rows, scrollback: SCROLLBACK_LINES, allowProposedApi: true, logLevel: "off" });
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

  return {
    term,
    isCursorVisible: () => cursorVisible,
    bracketedPaste: () => term.modes.bracketedPasteMode,
    write: (data, onParsed) => term.write(data, onParsed),
    flush: () => new Promise<void>((resolve) => term.write("", resolve)),
    synchronized: () => term.modes.synchronizedOutputMode,
    resize: (newCols, newRows) => term.resize(newCols, newRows),
    dispose: () => term.dispose(),
  };
}
