import type { FrameBody } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "preact/hooks";
import { applyFrame, type FrameState } from "./apply-frame";
import { enableGpu, releaseGpu, type Renderer } from "./gpu";
import { DEFAULT_LINE_RATIO, fitScale, fontSizeFor, gpuLetterSpacing, HOST_CHROME, measureLineRatio, terminalArea } from "./terminal-size";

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
    let disposed = false;
    // A caixa fica do tamanho da grade desenhada, como a janela de um terminal: sem faixa vazia à direita nem embaixo. O xterm
    // mede a letra nova ao desenhar, então a medida vem no quadro seguinte.
    // Se nem a letra mínima cabe (janela do app pequena, terminal enorme), a grade inteira encolhe para dentro do painel.
    let pending = 0;
    let area = { width: 0, height: 0 };
    const hug = () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        const screen = element.querySelector<HTMLElement>(".xterm-screen");
        const drawn = term.element;
        if (disposed || !screen || !drawn) return;
        const width = screen.offsetWidth;
        const height = screen.offsetHeight;
        const scale = fitScale({ width, height }, area);
        drawn.style.transformOrigin = "0 0";
        drawn.style.transform = scale < 1 ? `scale(${scale})` : "";
        element.style.width = `${Math.ceil(width * scale) + HOST_CHROME}px`;
        element.style.height = `${Math.ceil(height * scale) + HOST_CHROME}px`;
      });
    };
    let renderer: Renderer = "dom";
    const panel = element.closest<HTMLElement>(".desk-panel");
    const stage = panel?.parentElement ?? null;
    const fit = () => {
      area =
        panel && stage
          ? terminalArea({ panelWidth: panel.clientWidth, stageHeight: stage.clientHeight, hostTop: element.getBoundingClientRect().top - panel.getBoundingClientRect().top })
          : { width: element.clientWidth, height: element.clientHeight };
      const size = fontSizeFor(area.width, area.height, cols, rows, lineRatio);
      if (term.options.fontSize !== size) term.options.fontSize = size;
      const spacing = renderer === "gpu" ? gpuLetterSpacing(size, cols, area.width, window.devicePixelRatio) : 0;
      if (term.options.letterSpacing !== spacing) term.options.letterSpacing = spacing;
      hug();
    };
    enableGpu(term, (next) => {
      if (disposed) return;
      renderer = next;
      // Diz qual desenho está valendo, para os testes e para quem for investigar.
      element.dataset.renderer = next;
      fit();
    });
    // Janela arrastada para um monitor com outra escala: o tamanho em CSS não muda, mas a letra da GPU muda de largura.
    let scaleQuery: MediaQueryList | null = null;
    const onScale = () => {
      scaleQuery?.removeEventListener("change", onScale);
      scaleQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      scaleQuery.addEventListener("change", onScale);
      fit();
    };
    onScale();
    subscriptions.push({ dispose: () => scaleQuery?.removeEventListener("change", onScale) });
    // A letra acompanha o tamanho do palco e do painel, não só os quadros-chave.
    const resize = new ResizeObserver(fit);
    if (panel && stage) {
      resize.observe(panel);
      resize.observe(stage);
      // O que fica acima da caixa (a barra do agente, a fileira de "Permitir uso de IA"): com o painel no limite de altura,
      // ela cresce sem o painel mudar de tamanho, e a caixa precisa encolher.
      for (const above of Array.from(element.parentElement?.children ?? [])) if (above !== element) resize.observe(above);
    } else {
      resize.observe(element);
    }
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
        const regrid = frame.key && (frame.cols !== cols || frame.rows !== rows);
        if (regrid) {
          cols = frame.cols;
          rows = frame.rows;
          fit();
        }
        const result = applyFrame(term, frame, state);
        // A grade nova só existe depois do quadro: a caixa se ajusta a ela.
        if (regrid) hug();
        return result;
      },
    };
    onReady();
    return () => {
      disposed = true;
      cancelAnimationFrame(pending);
      resize.disconnect();
      if (handle.current?.agentId === agentId) handle.current = null;
      for (const subscription of subscriptions) subscription.dispose();
      if (interactive) focusRef.current?.(false);
      releaseGpu(element);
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
