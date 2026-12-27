import { expect, test } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

// Os Créditos (spec 13): a arte LPC, as fontes, os logos das IAs e as bibliotecas, tudo vindo dos arquivos do repositório no build.
test("Créditos pela tela inicial", async () => {
  const { app, page } = await office.launchApp();
  await page.getByRole("button", { name: "Créditos", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Créditos" });
  await expect(dialog).toBeVisible();
  for (const text of ["Criação", "Arte", "Eliza Wyatt", "Emojis", "Twemoji"]) await expect(dialog).toContainText(text);
  // De onde veio cada coisa e as licenças ficam recolhidas até alguém querer ver.
  const phaser = dialog.getByText("phaser", { exact: true });
  await expect(phaser).toBeHidden();
  await dialog.getByText("Licenças", { exact: true }).click();
  for (const text of ["OGA-BY 3.0", "CC-BY 4.0", "RNNoise", "phaser"]) await expect(dialog.getByText(text, { exact: true }).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Fechar" }).click();
  await expect(dialog).toBeHidden();
  await office.closeApp(app);
});

// Créditos ficam só no menu inicial (#40).
test("o menu Escritório não tem Créditos", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  await expect(page.getByRole("button", { name: "Menu (Esc)", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Créditos", exact: true })).toHaveCount(0);
});
