import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { NEWS, newsSince, type AppBridge } from "@workforces/protocol";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

const VERSION = (JSON.parse(readFileSync(new URL("../../app/package.json", import.meta.url), "utf8")) as { version: string }).version;
/** A versão de agora e a anterior, nas novidades. */
const [LATEST, PREVIOUS] = newsSince(NEWS, null, VERSION).shown as [(typeof NEWS)[number], (typeof NEWS)[number]];
const TITLE = `Novidades da versão ${VERSION}`;

const popup = (page: Page) => page.getByRole("dialog", { name: TITLE });
const readProfile = (dataDir: string) => JSON.parse(readFileSync(join(dataDir, "profile.json"), "utf8")) as { newsSeen?: string };

test("numa versão nova, o app para nas novidades; Continuar leva ao escritório salvo, e reabrir vai direto (#137)", async () => {
  const ana = await office.account("ana");
  const before = await office.login(ana);
  const dataDir = office.dataDirFor(before);
  await office.closeApp(office.appFor(before));
  writeFileSync(join(dataDir, "profile.json"), JSON.stringify({ ...readProfile(dataDir), newsSeen: PREVIOUS.version }));

  const { app, page } = await office.launchApp({ dataDir });
  await expect(popup(page)).toBeVisible();
  for (const item of LATEST.items) await expect(popup(page)).toContainText(item.text["pt-BR"]);
  await expect(popup(page)).not.toContainText("Também na");
  // Atrás está a tela inicial, com o escritório ainda fechado.
  await expect(page.getByRole("button", { name: "Continuar em" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { workforces: AppBridge }).workforces.offices.current())).toBeNull();

  const go = popup(page).getByRole("button", { name: "Continuar", exact: true });
  await expect(go).toBeFocused();
  await go.click();
  await expect(popup(page)).toHaveCount(0);
  await page.waitForFunction(() => "__workforces" in window);
  await expect(page.locator(".office-status .who")).toHaveText("ana");
  expect(readProfile(dataDir).newsSeen).toBe(VERSION);
  await office.closeApp(app);

  const again = await office.launchApp({ dataDir });
  await again.page.waitForFunction(() => "__workforces" in window);
  await expect(again.page.locator(".office-status .who")).toHaveText("ana");
  await expect(again.page.getByRole("dialog")).toHaveCount(0);
  await office.closeApp(again.app);
});

test("quem pulou versões vê até três; sair sem fechar as mostra de novo, e o Esc fecha (#137)", async () => {
  const { shown, more } = newsSince(NEWS, "0.1.0", VERSION);
  const first = await office.launchApp({ newsSeen: "0.1.0" });
  await expect(popup(first.page)).toBeVisible();
  await expect(popup(first.page).getByRole("heading", { level: 3 })).toHaveText(shown.slice(1).map((release) => `Também na ${release.version}`));
  await expect(popup(first.page).getByText("Há mais novidades em versões anteriores.")).toHaveCount(more ? 1 : 0);
  await office.closeApp(first.app);
  expect(readProfile(first.dataDir).newsSeen).toBe("0.1.0");

  const { app, page } = await office.launchApp({ dataDir: first.dataDir });
  await expect(popup(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Entrar num escritório" })).toBeVisible();
  expect(readProfile(first.dataDir).newsSeen).toBe(VERSION);
  await office.closeApp(app);
});

test("quem acabou de instalar não vê novidades (#137)", async () => {
  const { app, page, dataDir } = await office.launchApp({ profile: null });
  await expect(page.locator(".customize-first")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Já conta como vista: a próxima abertura desta versão também não mostra.
  expect(readProfile(dataDir).newsSeen).toBe(VERSION);
  await office.closeApp(app);
});

test("Novidades, na tela inicial, mostra as últimas de novo sem mexer na versão vista (#137)", async () => {
  const { app, page, dataDir } = await office.launchApp();
  await page.getByRole("button", { name: "Novidades", exact: true }).click();
  await expect(popup(page)).toContainText(`Também na ${PREVIOUS.version}`);
  await expect(popup(page).getByRole("link", { name: "Ver todas as versões" })).toHaveAttribute("href", "https://github.com/VitorHRFranco/WorkForces/releases");
  await popup(page).getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(popup(page)).toHaveCount(0);
  expect(readProfile(dataDir).newsSeen).toBe("999.0.0");
  await page.screenshot({ path: "test-results/novidades-menu.png" });
  await office.closeApp(app);
});

for (const [lang, title, button, link] of [
  ["pt-BR", TITLE, "Continuar", "Ver todas as versões"],
  ["en", `What's new in ${VERSION}`, "Continue", "See all versions"],
] as const) {
  test(`numa janela pequena, a lista rola e o botão continua à vista (${lang}, #137)`, async () => {
    const { app, page } = await office.launchApp({ newsSeen: "0.1.0", lang, size: { width: 640, height: 400 } });
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog).toContainText(LATEST.items[0]!.title[lang]);
    const list = dialog.locator(".news-list");
    await expect.poll(() => list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    await expect(dialog.getByRole("link", { name: link })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole("button", { name: button, exact: true })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `test-results/novidades-pequena-${lang}.png` });

    // Pelo teclado: o Tab leva à lista, e o End a rola até o fim.
    await page.keyboard.press("Tab");
    await expect(list).toBeFocused();
    await page.keyboard.press("End");
    await expect.poll(() => list.evaluate((element) => Math.round(element.scrollHeight - element.clientHeight - element.scrollTop))).toBeLessThanOrEqual(1);

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1024, 640));
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1024);
    await page.screenshot({ path: `test-results/novidades-${lang}.png` });
    await office.closeApp(app);
  });
}
