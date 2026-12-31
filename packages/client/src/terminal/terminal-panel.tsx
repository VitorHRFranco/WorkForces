import type { FrameBody, TerminalMouse } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { applyFrame, type FrameState } from "./apply-frame";
import { listenToCopy, textMoved } from "./copy";
import { TERMINAL_FONT } from "./fonts";
import { enableGpu, releaseGpu, type Renderer } from "./gpu";
import { listenToMouse } from "./panel-mouse";
import { DEFAULT_LINE_RATIO, fitScale, fontSizeFor, gpuLetterSpacing, HOST_CHROME, HOST_PADDING, measureLineRatio, terminalArea } from "./terminal-size";

export interface TerminalHandle {
  readonly agentId: string;
  apply(frame: FrameBody): "ok" | "gap" | "waiting";
}

/** Até a fonte do terminal carregar (o xterm mede a letra ao abrir). */
const FALLBACK_FONT = "ui-monospace, Consolas, monospace";
/** Quanto o "Copiado" fica na tela. */
const COPIED_MS = 1_200;

export function TerminalPanel({
  agentId,
  header,
  handle,
  onReady,
  onInput,
  onPaste,
  onMouse,
  onFocusChange,
  autoFocus = false,
}: {
  agentId: string;
  header?: ComponentChildren;
  handle: { current: TerminalHandle | null };
  /** Chamado quando o terminal já pode receber quadros: a página pede a tela inteira. */
  onReady: () => void;
  /** Sem isto o terminal é só leitura (mesa de visitante); com isto, o dono digita. */
  onInput?: (data: string) => void;
  /** A colagem inteira, à parte da digitação: quem recebe decide como mandar (o xterm daqui não sabe o modo do programa). */
  onPaste?: (text: string) => void;
  /** A roda, o clique e o "Voltar ao fim" de quem pode digitar (#170); sem isto, o terminal só mostra. */
  onMouse?: (mouse: TerminalMouse) => void;
  onFocusChange?: (focused: boolean) => void;
  /** Abre já com o foco no terminal (o dono abriu "Meus agentes" para digitar, #19). */
  autoFocus?: boolean;
}) {
  const pasteRef = useRef(onPaste);
  pasteRef.current = onPaste;
  // Os callbacks mudam a cada render; o terminal é montado uma vez por agente.
  const inputRef = useRef(onInput);
  inputRef.current = onInput;
  const mouseRef = useRef(onMouse);
  mouseRef.current = onMouse;
  /** A tela veio de cima do fim do histórico: alguém rolou, e todos veem a mesma. */
  const [scrolled, setScrolled] = useState(false);
  /** Quando foi a última cópia (0 = o aviso já saiu); cada uma recomeça a contagem. */
  const [copiedAt, setCopiedAt] = useState(0);
  useEffect(() => {
    if (copiedAt === 0) return;
    const timer = setTimeout(() => setCopiedAt(0), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copiedAt]);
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
      // O xterm mandaria setas ao programa para levar o cursor até o clique.
      altClickMovesCursor: false,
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
    if (mouseRef.current) subscriptions.push({ dispose: listenToMouse(term, (mouse) => mouseRef.current?.(mouse)) });
    subscriptions.push({ dispose: listenToCopy(term, () => !disposed && setCopiedAt(performance.now())) });
    setScrolled(false);
    setCopiedAt(0);
    let back = 0;
    let cols = 80;
    let rows = 24;
    let lineRatio = DEFAULT_LINE_RATIO;
    let disposed = false;
    // A caixa vai de um lado ao outro do painel e tem a altura da grade desenhada, como a janela de um terminal. A letra cresce
    // em pixels inteiros: o que falta para a grade encher a largura fica dentro da caixa, metade de cada lado. O xterm mede a
    // letra nova ao desenhar, então a medida vem no quadro seguinte.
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
        const wide = Math.ceil(width * scale);
        const spare = panel ? Math.max(0, area.width - wide) : 0;
        element.style.width = `${wide + spare + HOST_CHROME}px`;
        element.style.paddingInline = `${HOST_PADDING + Math.floor(spare / 2)}px`;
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
      // O que fica acima da caixa (o topo do painel, com as abas, a cota e quem pode usar): com o painel no limite de altura,
      // ele cresce sem o painel mudar de tamanho, e a caixa precisa encolher.
      const head = panel.querySelector(".panel-head");
      if (head) resize.observe(head);
      const box = element.parentElement;
      for (const above of Array.from(box?.parentElement?.children ?? [])) if (above !== box) resize.observe(above);
    } else {
      resize.observe(element);
    }
    // Trocar a família faz o xterm medir de novo; com a fonte já em cache, a troca é imediata.
    // O negrito e os símbolos também: a GPU guarda o desenho de cada letra, e ficaria com o da fonte do sistema.
    // Sem `document.fonts` não há como esperar a fonte carregar: fica a do sistema, sem trocar no meio.
    const fonts = typeof document.fonts === "undefined" ? null : document.fonts;
    if (fonts) {
      void Promise.all([fonts.load('14px "JetBrains Mono"'), fonts.load('bold 14px "JetBrains Mono"'), fonts.load('14px "WorkForces Symbols"', "⏺")]).then(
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
        if (result === "ok" && (frame.back ?? 0) !== back) {
          back = frame.back ?? 0;
          setScrolled(back > 0);
          if (textMoved(term.getSelectionPosition(), frame.lines)) term.clearSelection();
        }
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
      <div class="terminal-box">
        <div class="terminal-host" ref={container} />
        <div class="terminal-notes">
          {copiedAt !== 0 && (
            <p class="terminal-note" role="status">
              {t("panel.copied")}
            </p>
          )}
          {scrolled &&
            (onMouse ? (
              // Apertar não tira o foco do terminal: quem volta ao fim continua digitando.
              <button type="button" class="terminal-note" onMouseDown={(event) => event.preventDefault()} onClick={() => onMouse({ kind: "end" })}>
                {t("panel.toEnd")}
              </button>
            ) : (
              <p class="terminal-note" role="status">
                {t("panel.history")}
              </p>
            ))}
        </div>
      </div>
    </section>
  );
}
