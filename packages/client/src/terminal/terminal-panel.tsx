import type { FrameBody } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "preact/hooks";
import { applyFrame, type FrameState } from "./apply-frame";

export interface TerminalHandle {
  readonly agentId: string;
  apply(frame: FrameBody): "ok" | "gap" | "waiting";
}

const CHAR_WIDTH_RATIO = 0.6;

const LINE_HEIGHT_RATIO = 1.2;

/** A fonte do terminal (spec 7.2), embutida no app. O xterm mede a letra ao abrir: troca para ela quando terminar de carregar. */
const TERMINAL_FONT = '"JetBrains Mono", ui-monospace, Consolas, monospace';
const FALLBACK_FONT = "ui-monospace, Consolas, monospace";

function fontSizeFor(width: number, height: number, cols: number, rows: number): number {
  return Math.max(8, Math.min(16, Math.floor(width / (cols * CHAR_WIDTH_RATIO)), Math.floor(height / (rows * LINE_HEIGHT_RATIO))));
}

export function TerminalPanel({
  agentId,
  header,
  handle,
  onReady,
  onInput,
  onFocusChange,
}: {
  agentId: string;
  header: ComponentChildren;
  handle: { current: TerminalHandle | null };
  /** Chamado quando o terminal já pode receber quadros: a página pede a tela inteira. */
  onReady: () => void;
  /** Sem isto o terminal é só leitura (mesa de visitante); com isto, o dono digita. */
  onInput?: (data: string) => void;
  onFocusChange?: (focused: boolean) => void;
}) {
  // Os callbacks mudam a cada render; o terminal é montado uma vez por agente.
  const inputRef = useRef(onInput);
  inputRef.current = onInput;
  const focusRef = useRef(onFocusChange);
  focusRef.current = onFocusChange;
  const interactive = onInput !== undefined;
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = container.current!;
    // Sem onInput é só leitura: o visitante nunca digita no agente de outra pessoa.
    const term = new Terminal({
      disableStdin: !interactive,
      cursorBlink: false,
      scrollback: 0,
      allowProposedApi: true,
      fontSize: 14,
      fontFamily: FALLBACK_FONT,
      theme: { background: "#0d0f10" },
    });
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = "11";
    term.open(element);
    const textarea = term.textarea;
    const subscriptions: { dispose(): void }[] = [];
    if (interactive) {
      subscriptions.push(term.onData((data) => inputRef.current?.(data)));
      textarea?.addEventListener("focus", () => focusRef.current?.(true));
      textarea?.addEventListener("blur", () => focusRef.current?.(false));
    } else if (textarea) {
      // Só leitura de verdade: o terminal nunca fica com o foco (senão as teclas deixam de ir para o jogo).
      textarea.tabIndex = -1;
      textarea.addEventListener("focus", () => textarea.blur());
    }
    let cols = 80;
    let rows = 24;
    const fit = () => {
      term.options.fontSize = fontSizeFor(element.clientWidth, element.clientHeight, cols, rows);
    };
    // A fonte acompanha a largura do painel, não só os quadros-chave.
    const resize = new ResizeObserver(fit);
    resize.observe(element);
    let disposed = false;
    // Trocar a família faz o xterm medir de novo; com a fonte já em cache, a troca é imediata.
    void document.fonts?.load('14px "JetBrains Mono"').then(
      () => {
        if (disposed) return;
        term.options.fontFamily = TERMINAL_FONT;
        fit();
      },
      () => undefined,
    );
    const state: FrameState = { lastSeq: null, lastResyncAt: Date.now() };
    handle.current = {
      agentId,
      apply: (frame) => {
        if (frame.key && (frame.cols !== cols || frame.rows !== rows)) {
          cols = frame.cols;
          rows = frame.rows;
          fit();
        }
        return applyFrame(term, frame, state);
      },
    };
    onReady();
    return () => {
      disposed = true;
      resize.disconnect();
      if (handle.current?.agentId === agentId) handle.current = null;
      for (const subscription of subscriptions) subscription.dispose();
      if (interactive) focusRef.current?.(false);
      term.dispose();
    };
  }, [agentId]);

  return (
    <section class="panel">
      {header}
      <div class="terminal-host" ref={container} />
    </section>
  );
}
