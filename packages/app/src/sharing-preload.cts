import electron = require("electron");
const { ipcRenderer } = electron;

// Só o que esta página usa: os tipos do DOM inteiro brigam com os do Node no resto do app.
interface StripElement {
  textContent: string;
  scrollWidth: number;
  addEventListener(event: "click", listener: () => void): void;
}
const { document, addEventListener } = globalThis as unknown as {
  document: { getElementById(id: string): StripElement | null; fonts: { ready: Promise<unknown> } };
  addEventListener(event: "DOMContentLoaded", listener: () => void): void;
};

// A faixa "Você está compartilhando" (#118). Não dá nada à página: só escreve o texto e avisa do clique.
addEventListener("DOMContentLoaded", () => {
  const strip = document.getElementById("faixa")!;
  const text = document.getElementById("texto")!;
  const stop = document.getElementById("parar")!;
  const measure = (): void => ipcRenderer.send("sharing:width", strip.scrollWidth + 16);
  ipcRenderer.on("sharing:state", (_event, state: { text: string; stop: string }) => {
    text.textContent = state.text;
    stop.textContent = state.stop;
    measure();
  });
  stop.addEventListener("click", () => ipcRenderer.send("sharing:stop"));
  void document.fonts.ready.then(measure);
  ipcRenderer.send("sharing:ready");
});
