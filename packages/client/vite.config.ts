import { readFileSync } from "node:fs";
import preact from "@preact/preset-vite";
import { defaultClientConditions, defineConfig } from "vite";

// A versão do app (a do instalador) aparece no rodapé da tela inicial.
const appVersion = (JSON.parse(readFileSync(new URL("../app/package.json", import.meta.url), "utf8")) as { version: string }).version;

export default defineConfig({
  plugins: [preact()],
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  // Lê o protocolo direto do código-fonte, como o resto do monorepo.
  resolve: { conditions: ["source", ...defaultClientConditions] },
  // O Phaser sozinho passa de 1 MB minificado; não é um problema para o escritório.
  build: { chunkSizeWarningLimit: 2500 },
});
