import type { FrameBody } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "preact/hooks";
import { applyFrame, type FrameState } from "./apply-frame";
import { DEFAULT_LINE_RATIO, fontSizeFor, measureLineRatio } from "./terminal-size";

export interface TerminalHandle {
  readonly agentId: string;
  apply(frame: FrameBody): "ok" | "gap" | "waiting";
}

/** A fonte do terminal (spec 7.2), embutida no app. O xterm mede a letra ao abrir: troca para ela quando terminar de carregar. */
const TERMINAL_FONT = '"JetBrains Mono", ui-monospace, Consolas, monospace';
const FALLBACK_FONT = "ui-monospace, Consolas, monospace";

export function TerminalPanel({
  agentId,
  header,
  handle,
  onReady,
  onInput,
  onPaste,
  onFocusChange,
  autoFocus = false,
}: {
  agentId: string;
  header: ComponentChildren;
  handle: { current: TerminalHandle | null };
  /** Chamado quando o terminal já pode receber quadros: a página pede a tela inteira. */
  onReady: () => void;
  /** Sem isto o terminal é só leitura (mesa de visitante); com isto, o dono digita. */
  onInput?: (data: string) => void;
  /** A colagem inteira, à parte da digitação: quem recebe decide como mandar (o xterm daqui não sabe o modo do programa). */
  onPaste?: (text: string) => void;
  onFocusChange?: (focused: boolean) => void;
  /** Abre já com o foco no terminal (o dono abriu "Meus agentes" para digitar, #19). */
  autoFocus?: boolean;
}) {
  const pasteRef = useRef(onPaste);
  pasteRef.current = onPaste;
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
      // A colagem passa antes do xterm (fase de captura): ele a mandaria como digitação, sem as marcas do bracketed paste,
      // porque o modo do programa só a ponte conhece (#19).
      const onPasteEvent = (event: ClipboardEvent) => {
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (!pasteRef.current || text === "") return;
        event.preventDefault();
        event.stopImmediatePropagation();
        pasteRef.current(text);
      };
      element.addEventListener("paste", onPasteEvent, true);
      subscriptions.push({ dispose: () => element.removeEventListener("paste", onPasteEvent, true) });
      const onFocus = () => focusRef.current?.(true);
      const onBlur = () => focusRef.current?.(false);
      textarea?.addEventListener("focus", onFocus);
      textarea?.addEventListener("blur", onBlur);
      subscriptions.push({
        dispose: () => {
          textarea?.removeEventListener("focus", onFocus);
          textarea?.removeEventListener("blur", onBlur);
        },
      });
      // Depois dos ouvintes de foco: a página fica sabendo que o terminal pegou o teclado (#19).
      if (autoFocus) term.focus();
    } else if (textarea) {
      // Só leitura de verdade: o terminal nunca fica com o foco (senão as teclas deixam de ir para o jogo).
      textarea.tabIndex = -1;
      textarea.addEventListener("focus", () => textarea.blur());
    }
    let cols = 80;
    let rows = 24;
    let lineRatio = DEFAULT_LINE_RATIO;
    const fit = () => {
      term.options.fontSize = fontSizeFor(element.clientWidth, element.clientHeight, cols, rows, lineRatio);
    };
    // A fonte acompanha a largura do painel, não só os quadros-chave.
    const resize = new ResizeObserver(fit);
    resize.observe(element);
    let disposed = false;
    // Trocar a família faz o xterm medir de novo; com a fonte já em cache, a troca é imediata.
    // O negrito também: senão as células em negrito aparecem um instante na fonte do sistema.
    // Sem `document.fonts` não há como esperar a fonte carregar: fica a do sistema, sem trocar no meio.
    const fonts = typeof document.fonts === "undefined" ? null : document.fonts;
    if (fonts) {
      void Promise.all([fonts.load('14px "JetBrains Mono"'), fonts.load('bold 14px "JetBrains Mono"')]).then(
        () => {
          if (disposed) return;
          term.options.fontFamily = TERMINAL_FONT;
          lineRatio = measureLineRatio(TERMINAL_FONT);
          fit();
        },
        () => undefined,
      );
    }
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
