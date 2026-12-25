import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { compareVersions, latestNews, NEWS, type AppBridge } from "@workforces/protocol";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

const VERSION = (JSON.parse(readFileSync(new URL("../../app/package.json", import.meta.url), "utf8")) as { version: string }).version;
/** As versões que o popup oferece: a de agora, a anterior e as outras. */
const OFFERED = latestNews(NEWS, VERSION);
const [LATEST, PREVIOUS] = OFFERED as [(typeof NEWS)[number], (typeof NEWS)[number]];
const TITLE = `Novidades da versão ${VERSION}`;

const popup = (page: Page) => page.getByRole("dialog", { name: TITLE });
/** O popup em qualquer das versões. */
const sheet = (page: Page) => page.locator(".modal.news");
const versions = (page: Page) => sheet(page).getByRole("tab");
const box = async (page: Page) => (await sheet(page).boundingBox())!;
/** A altura, depois que o deslize termina. */
async function settled(page: Page): Promise<{ y: number; height: number }> {
  await expect(sheet(page)).not.toHaveClass(/is-sizing/);
  return box(page);
}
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
  // As últimas versões ao lado; só a de agora era novidade, e ela já está aberta.
  await expect(versions(page)).toHaveText(OFFERED.map((release) => release.version));
  await expect(sheet(page).getByRole("tab", { selected: true })).toHaveText(VERSION);
  await expect(sheet(page).locator(".is-unseen")).toHaveCount(0);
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

test("quem pulou versões vê quais falta ver; sair sem fechar mostra de novo, e o Esc fecha (#137)", async () => {
  const seen = OFFERED[2]!.version;
  const skipped = OFFERED.filter((release) => compareVersions(release.version, seen) > 0 && release.version !== VERSION).map((release) => release.version);
  const first = await office.launchApp({ newsSeen: seen });
  await expect(popup(first.page)).toBeVisible();
  await expect(sheet(first.page).locator(".is-unseen")).toHaveText(skipped);
  await versions(first.page).filter({ hasText: PREVIOUS.version }).click();
  await expect(first.page.getByRole("dialog", { name: `Novidades da versão ${PREVIOUS.version}` })).toBeVisible();
  for (const item of PREVIOUS.items) await expect(sheet(first.page)).toContainText(item.text["pt-BR"]);
  await expect(sheet(first.page)).not.toContainText(LATEST.items[0]!.text["pt-BR"]);
  await expect(sheet(first.page).locator(".is-unseen")).toHaveCount(skipped.length - 1);
  await office.closeApp(first.app);
  expect(readProfile(first.dataDir).newsSeen).toBe(seen);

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
  await expect(versions(page)).toHaveCount(OFFERED.length);
  await expect(sheet(page).locator(".is-unseen")).toHaveCount(0);
  await expect(popup(page).getByRole("link", { name: "Ver todas as versões" })).toHaveAttribute("href", "https://github.com/VitorHRFranco/WorkForces/releases");
  await popup(page).getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(popup(page)).toHaveCount(0);
  expect(readProfile(dataDir).newsSeen).toBe("999.0.0");
  await page.screenshot({ path: "test-results/novidades-menu.png" });
  await office.closeApp(app);
});

test("a altura acompanha a versão escolhida até o limite, e os botões não saem do lugar (#137)", async () => {
  const { app, page } = await office.launchApp({ newsSeen: PREVIOUS.version, size: { width: 1280, height: 760 } });
  const bySize = [...OFFERED].sort((a, b) => a.items.length - b.items.length);
  const [small, big] = [bySize[0]!.version, bySize.at(-1)!.version];
  const pick = (version: string) => versions(page).filter({ hasText: version }).click();
  await pick(small);
  const short = await settled(page);
  await page.screenshot({ path: "test-results/novidades-menor.png" });
  const place = await versions(page).first().boundingBox();
  await pick(big);
  const tall = await settled(page);
  await page.screenshot({ path: "test-results/novidades-maior.png" });
  expect(tall.height).toBeGreaterThan(short.height + 100);
  expect(tall.height).toBeLessThanOrEqual(760 * 0.85 + 1);
  expect(tall.y).toBeCloseTo(short.y, 0);
  expect(await versions(page).first().boundingBox()).toEqual(place);

  // O último botão não passa do pé da folha, nem na menor.
  await pick(small);
  expect((await settled(page)).height).toBeCloseTo(short.height, 0);
  const last = (await versions(page).last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(short.y + short.height);

  // Pelo teclado: as setas trocam de versão.
  await versions(page).filter({ hasText: small }).focus();
  await page.keyboard.press("Home");
  await expect(sheet(page).getByRole("tab", { selected: true })).toHaveText(VERSION);
  await page.keyboard.press("ArrowDown");
  await expect(sheet(page).getByRole("tab", { selected: true })).toHaveText(PREVIOUS.version);
  await expect(sheet(page).getByRole("tab", { selected: true })).toBeFocused();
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
    // A versão com mais itens não cabe nesta altura.
    const longest = [...OFFERED].sort((a, b) => b.items.length - a.items.length)[0]!;
    await dialog.getByRole("tab").filter({ hasText: longest.version }).click();
    const opened = sheet(page);
    const list = opened.locator(".news-list");
    await expect.poll(() => list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    await expect(opened.getByRole("link", { name: link })).toBeInViewport({ ratio: 1 });
    await expect(opened.getByRole("button", { name: button, exact: true })).toBeInViewport({ ratio: 1 });
    for (const tab of await versions(page).all()) await expect(tab).toBeInViewport({ ratio: 1 });
    await settled(page);
    await page.screenshot({ path: `test-results/novidades-pequena-${lang}.png` });

    // Pelo teclado: o Tab leva das versões à lista, e o End a rola até o fim.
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
