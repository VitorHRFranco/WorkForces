import { BrowserWindow, ipcMain, screen, type IpcMainEvent } from "electron";
import { tr } from "../i18n.js";

const HEIGHT = 60;
const START_WIDTH = 420;
const MAX_WIDTH = 900;
const TOP_GAP = 10;

const viewersText = (count: number): string => (count === 0 ? tr("app.sharing.none") : count === 1 ? tr("app.sharing.one") : tr("app.sharing.many", { n: count }));

/** A faixa "Você está compartilhando" (#118): por cima de tudo, sem pegar o foco, também com o app minimizado. */
export class SharingWindow {
  private win: BrowserWindow | null = null;
  private count = 0;

  constructor(
    private readonly page: { url: string; preload: string },
    private readonly onStop: (byPerson: boolean) => void,
  ) {
    const mine = (event: IpcMainEvent): boolean => this.win !== null && !this.win.isDestroyed() && event.sender === this.win.webContents;
    ipcMain.on("sharing:stop", (event) => {
      if (mine(event)) this.onStop(true);
    });
    ipcMain.on("sharing:ready", (event) => {
      if (mine(event)) this.tell();
    });
    ipcMain.on("sharing:width", (event, width: unknown) => {
      if (mine(event) && typeof width === "number" && width > 0) this.place(Math.min(MAX_WIDTH, Math.ceil(width)));
    });
  }

  /** Para tirar a própria faixa da lista de janelas. */
  sourceId(): string | null {
    return this.win && !this.win.isDestroyed() ? this.win.getMediaSourceId() : null;
  }

  open(): void {
    this.count = 0;
    if (this.win && !this.win.isDestroyed()) return this.tell();
    const win = new BrowserWindow({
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

  /** No alto e no meio da tela principal; a pessoa pode arrastar, e a largura nova cresce para os dois lados. */
  private place(width: number): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const old = win.getBounds();
    const area = screen.getPrimaryDisplay().workArea;
    const shown = win.isVisible();
    const middle = shown ? old.x + old.width / 2 : area.x + area.width / 2;
    win.setBounds({ x: Math.round(middle - width / 2), y: shown ? old.y : area.y + TOP_GAP, width, height: HEIGHT });
  }
}
