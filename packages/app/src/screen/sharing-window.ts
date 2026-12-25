import { BrowserWindow, ipcMain, screen, type IpcMainEvent } from "electron";
import { tr } from "../i18n.js";
import { stripSpot, type Box } from "./strip-spot.js";

const HEIGHT = 60;
const START_WIDTH = 420;
const MAX_WIDTH = 900;
/** Mais longe que isto de onde o app a pôs: a pessoa a arrastou. */
const DRAGGED = 24;
/** A janela do app avisa que mudou antes de ter o tamanho novo. */
const APP_MOVED_MS = 150;

const viewersText = (count: number): string => (count === 0 ? tr("app.sharing.none") : count === 1 ? tr("app.sharing.one") : tr("app.sharing.many", { n: count }));

/** A faixa "Você está compartilhando" (#118): por cima de tudo, sem pegar o foco, também com o app minimizado. */
export class SharingWindow {
  private win: BrowserWindow | null = null;
  private count = 0;
  /** O monitor mostrado; null: uma janela, e a faixa fica no principal. */
  private display: string | null = null;
  /** Onde o app a pôs; null depois que a pessoa a arrastou. */
  private placed: { x: number; y: number } | null = null;
  private width = START_WIDTH;
  private appMovedTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly page: { url: string; preload: string },
    private readonly onStop: (byPerson: boolean) => void,
    /** A janela do app, se estiver à vista. */
    private readonly appBox: () => Box | null,
  ) {
    const mine = (event: IpcMainEvent): boolean => this.win !== null && !this.win.isDestroyed() && event.sender === this.win.webContents;
    ipcMain.on("sharing:stop", (event) => {
      if (mine(event)) this.onStop(true);
    });
    ipcMain.on("sharing:ready", (event) => {
      if (mine(event)) this.tell();
    });
    ipcMain.on("sharing:width", (event, width: unknown) => {
      if (mine(event) && typeof width === "number" && width > 0) this.settle(Math.min(MAX_WIDTH, Math.ceil(width)));
    });
  }

  /** Para tirar a própria faixa da lista de janelas. */
  sourceId(): string | null {
    return this.win && !this.win.isDestroyed() ? this.win.getMediaSourceId() : null;
  }

  /** Já aberta (a pessoa trocou o que mostra), só vai para o outro monitor. */
  open(display: string | null): void {
    const moved = display !== this.display;
    this.display = display;
    if (this.win && !this.win.isDestroyed()) {
      if (moved) this.put();
      return;
    }
    this.count = 0;
    this.width = START_WIDTH;
    this.placed = this.spot();
    const win = new BrowserWindow({
      ...this.placed,
      width: START_WIDTH,
      height: HEIGHT,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      title: "WorkForces",
      webPreferences: { preload: this.page.preload, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    this.win = win;
    win.setAlwaysOnTop(true, "screen-saver");
    if (process.platform === "linux") win.setVisibleOnAllWorkspaces(true);
    // Fora da imagem que os outros veem. O Linux não tem isso: lá ela aparece na tela inteira compartilhada.
    win.setContentProtection(true);
    win.once("ready-to-show", () => {
      if (!win.isDestroyed()) win.showInactive();
    });
    // Sem a faixa não há compartilhamento: se ela não abrir, ou cair, ele acaba.
    const lost = (): void => {
      if (this.win === win) this.onStop(false);
    };
    win.on("closed", lost);
    win.webContents.on("render-process-gone", lost);
    win.loadURL(this.page.url).catch(lost);
  }

  viewers(count: number): void {
    this.count = count;
    this.tell();
  }

  close(): void {
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  private tell(): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send("sharing:state", { text: viewersText(this.count), stop: tr("app.sharing.stop") });
  }

  /** A janela do app mudou de lugar ou de tamanho, ou sumiu: a faixa não cobre a barrinha dela. */
  appMoved(): void {
    clearTimeout(this.appMovedTimer);
    if (this.win) this.appMovedTimer = setTimeout(() => this.settle(), APP_MOVED_MS);
  }

  /** Arrastada pela pessoa, a faixa fica onde está e cresce para os dois lados. */
  private settle(width = this.width): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    this.width = width;
    const old = win.getBounds();
    if (this.placed && Math.abs(old.x - this.placed.x) <= DRAGGED && Math.abs(old.y - this.placed.y) <= DRAGGED) return this.put();
    this.placed = null;
    win.setBounds({ x: Math.round(old.x + (old.width - width) / 2), y: old.y, width, height: HEIGHT });
  }

  private put(): void {
    this.placed = this.spot();
    this.win?.setBounds({ ...this.placed, width: this.width, height: HEIGHT });
  }

  private spot(): { x: number; y: number } {
    const display = screen.getAllDisplays().find(({ id }) => String(id) === this.display) ?? screen.getPrimaryDisplay();
    return stripSpot(display.workArea, { width: this.width, height: HEIGHT }, this.appBox());
  }
}
