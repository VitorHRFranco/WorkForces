// Uma janela de brinquedo, de uma cor só, para compartilhar nos testes (#118): nunca a tela de quem roda os testes.
import { app, BrowserWindow, screen } from "electron";

app.whenReady().then(() => {
  const { workArea } = screen.getAllDisplays().at(-1);
  // Sem gerenciador de janelas (o CI), ela fica por cima das outras.
  const toy = new BrowserWindow({ x: workArea.x + 40, y: workArea.y + 700, width: 640, height: 480, show: false, focusable: false, alwaysOnTop: process.platform === "linux", title: process.argv.at(-1) });
  toy.on("page-title-updated", (event) => event.preventDefault());
  void toy.loadURL("data:text/html,<body style='background:rgb(0,200,80)'>").then(() => toy.showInactive());
});
app.on("window-all-closed", () => app.quit());
