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

test("com os sons desligados no perfil, nada toca (#65)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));

  // A preferência mora no perfil do app; o escritório a lê ao abrir (a tela para mudá-la vem depois).
  await anaPage.evaluate(() => (window as unknown as { workforces: { prefs: { sounds: { set(p: { on: boolean; volume: number }): Promise<void> } } } }).workforces.prefs.sounds.set({ on: false, volume: 0.5 }));
  await anaPage.reload();
  await expect(anaPage.locator(".office-status .who")).toHaveText("ana", { timeout: 30_000 });
  await anaPage.waitForFunction(() => "__wfSounds" in window);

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
