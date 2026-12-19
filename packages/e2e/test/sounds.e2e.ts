import { expect, test, type Page } from "@playwright/test";
import { startOffice, stays, type Office } from "./support/office.js";

let office: Office;
test.beforeEach(async () => {
  office = await startOffice();
});
test.afterEach(async () => {
  await office?.stop();
});

type SoundHook = { __wfSounds: { played(): string[]; clear(): void } };
const played = (page: Page) => page.evaluate(() => (window as unknown as SoundHook).__wfSounds.played());
const clearPlayed = (page: Page) => page.evaluate(() => (window as unknown as SoundHook).__wfSounds.clear());

test("porta ao entrar, abrir e fechar o chat e bloop na menção (#65)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  expect(await played(anaPage)).not.toContain("door");
  await clearPlayed(anaPage);

  // Bia entra no escritório: ana registra "door".
  const biaPage = await office.login(await office.account("bia"));
  await expect.poll(() => played(anaPage)).toContain("door");

  // Ana abre e fecha o chat: "open" e "close".
  await clearPlayed(anaPage);
  await anaPage.getByRole("button", { name: "Chat", exact: true }).click();
  const anaChat = anaPage.getByRole("region", { name: "Chat" });
  await expect(anaChat).toBeVisible();
  await expect.poll(() => played(anaPage)).toEqual(["open"]);

  await anaChat.getByRole("button", { name: "Fechar o chat" }).click();
  await expect(anaChat).toBeHidden();
  await expect.poll(() => played(anaPage)).toEqual(["open", "close"]);

  // Bia menciona @ana: ana registra "bloop".
  await clearPlayed(anaPage);
  await biaPage.getByRole("button", { name: "Chat", exact: true }).click();
  const biaField = biaPage.getByRole("combobox", { name: "Mensagem" });
  await biaField.fill("@ana oi");
  await biaField.press("Enter");
  await expect.poll(() => played(anaPage)).toContain("bloop");
});

test("com \"Sons ligados\" desligado em Esc → Configurações, nada toca (#65)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));

  await anaPage.keyboard.press("Escape");
  const pause = anaPage.getByRole("dialog", { name: "Pausa" });
  await expect(pause).toBeVisible();
  await pause.getByRole("button", { name: "Configurações" }).click();
  const settings = anaPage.getByRole("dialog", { name: "Configurações" });
  await settings.getByRole("tab", { name: "Sons" }).click();
  const option = settings.getByRole("checkbox", { name: "Sons ligados" });
  await expect(option).toBeChecked();
  await option.uncheck();
  await settings.getByRole("button", { name: "Voltar" }).click();
  await pause.getByRole("button", { name: "Continuar" }).click();
  await expect(pause).toHaveCount(0);

  await clearPlayed(anaPage);

  // Abrir e fechar o chat não dispara som.
  await anaPage.getByRole("button", { name: "Chat", exact: true }).click();
  const anaChat = anaPage.getByRole("region", { name: "Chat" });
  await expect(anaChat).toBeVisible();
  await anaChat.getByRole("button", { name: "Fechar o chat" }).click();
  await expect(anaChat).toBeHidden();

  // Menção chega ao cliente, mas não dispara "bloop".
  await biaPage.getByRole("button", { name: "Chat", exact: true }).click();
  const biaField = biaPage.getByRole("combobox", { name: "Mensagem" });
  await biaField.fill("@ana oi");
  await biaField.press("Enter");
  await expect(anaPage.getByRole("status").filter({ hasText: "bia mencionou você" })).toBeVisible();

  // Caio entra: sem porta.
  await office.login(await office.account("caio"));
  await expect(anaPage.locator(".office-online")).toContainText("3");

  await stays(() => played(anaPage), [], 500);
});
