import type { Point } from "@workforces/protocol";

/**
 * Medidas do .desk-panel em styles.css: `right: 12px` e
 * `width: min(760px, max(480px, calc(100% - 464px)), calc(100% - 24px))` (464 = as duas margens + CORNER_ROW_WIDTH).
 */
const PANEL_MAX_WIDTH = 760;
/** Abaixo disso o terminal fica apertado demais: o painel para de encolher e passa a cobrir o mapa. */
const PANEL_MIN_WIDTH = 480;
const PANEL_MARGIN = 12;
/** Com menos mapa que isso à vista, não vale a pena desviar a câmera. */
const MIN_VISIBLE = 240;

/** O que a linha mais larga da pilha ocupa: o botão grande (64), o vão (14) e 6 minis de 50 com 5 vãos de 10, mais a margem. */
const CORNER_ROW_WIDTH = 64 + 14 + 6 * 50 + 5 * 10 + PANEL_MARGIN;

/**
 * A largura do painel aberto: encolhe para a pilha de botões (com um menu aberto) caber à esquerda dele, como na janela
 * grande, e com isso também sobra mapa à vista (#10). Para em PANEL_MIN_WIDTH: daí para baixo a pilha passa por cima.
 */
function panelWidth(canvasWidth: number): number {
  return Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, canvasWidth - 2 * PANEL_MARGIN - CORNER_ROW_WIDTH), canvasWidth - 2 * PANEL_MARGIN);
}

/** Quantos px de tela, a partir da direita do canvas, o painel do terminal cobre (0 se fechado ou se a janela for estreita demais). */
export function panelInset(canvasWidth: number, open: boolean): number {
  if (!open) return 0;
  const inset = panelWidth(canvasWidth) + PANEL_MARGIN;
  return canvasWidth - inset >= MIN_VISIBLE ? inset : 0;
}

/**
 * Distância da pilha de botões do canto até a direita do palco: encosta na borda esquerda do painel aberto. Se ali não cabe um menu
 * aberto (o painel cobre quase tudo), fica no canto, por cima do painel: os minis nunca saem da tela.
 */
export function cornerRight(stageWidth: number, panelOpen: boolean): number {
  const inset = panelInset(stageWidth, panelOpen);
  if (inset === 0 || stageWidth - inset - PANEL_MARGIN < CORNER_ROW_WIDTH) return PANEL_MARGIN;
  return inset + PANEL_MARGIN;
}

/** Metade da barrinha da voz (#89), com folga; com o botão da tela (#118), mais larga. */
const VOICE_BAR_HALF = 64;
const VOICE_BAR_SCREEN_HALF = 91;
/** O post-it do chat no canto esquerdo: 16 de margem e 64 de largura. */
const CHAT_BUTTON_RIGHT = 80;

/** Onde começa a pilha de botões do canto, com ou sem a fileira de um menu aberto. */
function stackLeftEdge(stageWidth: number, panelOpen: boolean, menuOpen: boolean): number {
  return stageWidth - cornerRight(stageWidth, panelOpen) - (menuOpen ? CORNER_ROW_WIDTH - PANEL_MARGIN : 64);
}

/** Com um menu aberto, a barrinha da voz não cabe entre o chat e a fileira de botões: ela sobe para cima da fileira, em vez de cobri-la (#177). */
export function voiceBarRaised(stageWidth: number, panelOpen: boolean, menuOpen: boolean, withScreen = false): boolean {
  const half = withScreen ? VOICE_BAR_SCREEN_HALF : VOICE_BAR_HALF;
  return menuOpen && stackLeftEdge(stageWidth, panelOpen, true) < CHAT_BUTTON_RIGHT + 2 * half;
}

/** O meio da barrinha da voz (#89): no meio do mapa à vista, sem passar por cima do chat, da pilha do canto nem do painel. */
export function voiceBarCenter(stageWidth: number, panelOpen: boolean, menuOpen: boolean, withScreen = false): number {
  const half = withScreen ? VOICE_BAR_SCREEN_HALF : VOICE_BAR_HALF;
  const visible = panelOpen ? stageWidth - panelWidth(stageWidth) - PANEL_MARGIN : stageWidth;
  const stackLeft = stackLeftEdge(stageWidth, panelOpen, menuOpen && !voiceBarRaised(stageWidth, panelOpen, menuOpen, withScreen));
  const min = CHAT_BUTTON_RIGHT + half;
  return Math.round(Math.max(min, Math.min(visible / 2, stackLeft - half)));
}

/** A plaquinha do zoom (#138) ao lado do chat aberto: o meio dela (`.chat ~ .zoom-note`, em styles.css), e metade da largura, com folga. */
const ZOOM_NOTE_BESIDE_CHAT = 465;
const ZOOM_NOTE_HALF = 35;

/** Se a plaquinha do zoom cabe entre o chat aberto e o painel do terminal (ou a borda da janela). Não cabendo, ela fica acima do chat. */
export function zoomNoteBesideChat(stageWidth: number, panelOpen: boolean): boolean {
  const visible = panelOpen ? stageWidth - panelWidth(stageWidth) - PANEL_MARGIN : stageWidth;
  return ZOOM_NOTE_BESIDE_CHAT + ZOOM_NOTE_HALF <= visible;
}

/** Metade da barrinha do foco (#177), com folga, e o meio dela ao lado do chat aberto (`.chat ~ .focus-bar`, em styles.css). */
const FOCUS_BAR_HALF = 164;
const FOCUS_BAR_BESIDE_CHAT = 600;

/** Até onde a barrinha do foco vai à direita: fica na altura da pilha de botões, e não passa por cima dela nem do painel. */
function focusBarLimit(stageWidth: number, panelOpen: boolean): number {
  const visible = panelOpen ? stageWidth - panelWidth(stageWidth) - PANEL_MARGIN : stageWidth;
  return Math.min(visible, stackLeftEdge(stageWidth, panelOpen, false));
}

/** O meio da barrinha do foco (#177): em cima da barrinha da voz (`voiceCenter`), desviando da pilha de botões, que a da voz não alcança. */
export function focusBarCenter(stageWidth: number, panelOpen: boolean, voiceCenter: number): number {
  return Math.max(FOCUS_BAR_HALF, Math.min(voiceCenter, focusBarLimit(stageWidth, panelOpen) - FOCUS_BAR_HALF));
}

/** Se a barrinha do foco cabe ao lado do chat aberto. Não cabendo, ela fica acima dele, como a plaquinha do zoom. */
export function focusBarBesideChat(stageWidth: number, panelOpen: boolean): boolean {
  return FOCUS_BAR_BESIDE_CHAT + 160 <= focusBarLimit(stageWidth, panelOpen);
}

const SCREEN_PANEL_MAX = 420;
const SCREEN_PANEL_MIN = 240;

/**
 * O quadro de quem assiste a uma tela (#118): um quarto da largura, no alto à direita do mapa à vista. `beside: false`: não cabe ao lado dos avisos
 * do alto, e entra embaixo deles.
 */
export function screenPanelSpot(stageWidth: number, panelOpen: boolean): { right: number; width: number; beside: boolean } {
  const right = panelOpen ? panelWidth(stageWidth) + 2 * PANEL_MARGIN : PANEL_MARGIN;
  const free = stageWidth - right - PANEL_MARGIN;
  const width = Math.max(SCREEN_PANEL_MIN, Math.min(SCREEN_PANEL_MAX, Math.round(stageWidth / 4), free));
  return { right, width, beside: free - width - PANEL_MARGIN >= TOP_BESIDE_MIN };
}

type Size = { width: number; height: number };

/**
 * O ponto do mapa no canto de cima à esquerda da tela, com `focus` no meio do que o painel deixa à vista (#138). A borda do mapa não
 * segura a câmera: perto dela, o lado de fora aparece. Só o `focus` não sai do mapa, para ninguém o perder de vista arrastando.
 */
export function cameraCorner(map: Size, view: Size, insetPx: number, zoom: number, focus: Point): Point {
  const along = (length: number, visible: number, at: number): number => Math.max(0, Math.min(at, length)) - visible / 2;
  return { x: along(map.width, (view.width - insetPx) / zoom, focus.x), y: along(map.height, view.height / zoom, focus.y) };
}

/** Largura máxima da coluna do alto (status e avisos): não passa da borda do painel aberto. */
const TOP_MAX_WIDTH = 560;

/** Abaixo disso os avisos não cabem antes do painel: passam por baixo dele (z-index menor). */
const TOP_MIN_WIDTH = 160;
/** Com menos que isto ao lado do painel da tela, os avisos ficariam espremidos. */
const TOP_BESIDE_MIN = 300;

export function topWidth(stageWidth: number, panelOpen: boolean): number {
  if (stageWidth <= 0) return TOP_MAX_WIDTH; // antes da primeira medida do palco
  if (!panelOpen) return Math.min(TOP_MAX_WIDTH, stageWidth - 2 * PANEL_MARGIN);
  // A borda real do painel (mesmo quando panelInset dá 0 para a câmera, o painel ainda começa antes da direita).
  const panelLeft = stageWidth - (panelWidth(stageWidth) + PANEL_MARGIN);
  return Math.min(TOP_MAX_WIDTH, Math.max(TOP_MIN_WIDTH, panelLeft - 2 * PANEL_MARGIN));
}
