import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Pacotes do workspace são lidos direto do código-fonte (condição "source").
  // virtual:bibliotecas (a lista dos Créditos) só existe com o plugin do cliente; nos testes, uma lista de exemplo.
  resolve: { conditions: ["source"], alias: { "virtual:bibliotecas": fileURLToPath(new URL("packages/client/test/fixtures/bibliotecas.ts", import.meta.url)) } },
  ssr: { resolve: { conditions: ["source"] } },
  test: {
    include: ["packages/*/test/**/*.test.ts"],
    testTimeout: 20_000,
  },
});
