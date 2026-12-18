import { defineConfig } from "@playwright/test";

// Grava a sessão das demonstrações (`pnpm demo` na raiz), que o `pnpm demo:gifs` corta nos GIFs do README; não roda com os
// testes. A janela do app tem o tamanho que o session.capture.ts pede.
export default defineConfig({
  testDir: "demo",
  testMatch: "*.capture.ts",
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: "list",
});
