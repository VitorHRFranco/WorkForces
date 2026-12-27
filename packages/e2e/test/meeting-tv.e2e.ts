import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { enterMeetingRoom, leaveMeetingRoom, openTv, openWallBoard, positionOf, startOffice, walkTo, type Office } from "./support/office.js";

const MAPS = fileURLToPath(new URL("../../../assets/map/", import.meta.url));
/** A sala vai até o pé da parede do corredor, na soleira da porta. */
const ROOM_BOTTOM = 384;
/** Do corredor, a TV só cabe numa janela mais alta que a dos outros testes. */
const SIZE = { width: 1240, height: 800 };

type Hook = { __workforces: { tvs(): { shows: string; x: number; y: number }[]; wallHints(): number; hoverTip(): string | null; doors(): { id: string; closed: boolean }[] } };
const tv = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.tvs()[0]!);
const wallHints = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.wallHints());
const hoverTip = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTip());
const card = (page: Page) => page.getByRole("group", { name: "Reunião", exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function pointAtTv(page: Page): Promise<{ x: number; y: number }> {
  const at = await tv(page);
  await page.mouse.move(at.x, at.y);
  return at;
}
/** Do corredor, com o mapa afastado, a TV aparece na tela. */
async function seeTvFromHall(page: Page): Promise<void> {
  await walkTo(page, { x: 530, y: 416 }, ["x", "y"]);
  await walkTo(page, { x: 850, y: 416 }, ["x"]);
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 3000);
  await expect.poll(async () => (await tv(page)).y).toBeGreaterThan(20);
  await page.waitForTimeout(500);
}

let office: Office | undefined;
test.afterEach(async () => {
  await office?.stop();
  office = undefined;
});

test("a TV da sala conduz a reunião: o clique leva até ela, o cartão abre e fecha, e a sala fechada pede para bater (#150)", async () => {
  office = await startOffice();
  const ana = await office.login(await office.account("ana"), SIZE);
  const bia = await office.login(await office.account("bia"), SIZE);

  // De longe: a dica diz o que ela faz, e o clique leva ana até a sala, ao lado da TV.
  await seeTvFromHall(ana);
  await pointAtTv(ana);
  await expect.poll(() => hoverTip(ana)).toBe("Iniciar reunião");
  const far = await tv(ana);
  await ana.mouse.click(far.x, far.y);
  await expect(button(ana, "Iniciar reunião")).toBeVisible({ timeout: 15_000 });
  expect((await positionOf(ana, "ana"))!.y).toBeLessThan(160);
  // Quem já foi até a TV não precisa que ela pisque.
  expect(await wallHints(ana)).toBe(0);

  // O Esc fecha o cartão sem abrir a pausa, e o clique na TV o abre e fecha.
  await ana.keyboard.press("Escape");
  await expect(card(ana)).toHaveCount(0);
  await expect(ana.getByRole("dialog")).toHaveCount(0);
  await openTv(ana);
  const near = await tv(ana);
  await ana.mouse.click(near.x, near.y);
  await expect(card(ana)).toHaveCount(0);

  await openTv(ana);
  await button(ana, "Iniciar reunião").click();
  await expect(card(ana)).toContainText("Sua reunião");
  // As imagens trocam durante a reunião.
  await expect.poll(async () => (await tv(ana)).shows).toMatch(/^tv-\d$/);
  const { shows } = await tv(ana);
  await expect.poll(async () => (await tv(ana)).shows, { timeout: 12_000 }).not.toBe(shows);

  // Para bia, a dica diz de quem é a reunião. Com a sala fechada, o clique na TV a leva até a porta e bate.
  await seeTvFromHall(bia);
  await pointAtTv(bia);
  await expect.poll(() => hoverTip(bia)).toBe("Reunião de ana");
  await button(ana, "Fechar a sala").click();
  await expect.poll(() => bia.evaluate(() => (window as unknown as Hook).__workforces.doors().some(({ closed }) => closed))).toBe(true);
  const shut = await tv(bia);
  await bia.mouse.click(shut.x, shut.y);
  await expect(ana.locator(".meeting-invite", { hasText: "bia está batendo na porta" })).toBeVisible({ timeout: 15_000 });
  expect((await positionOf(bia, "bia"))!.y).toBeGreaterThan(ROOM_BOTTOM);
  await expect(card(bia)).toHaveCount(0);

  // Sair da sala fecha o cartão.
  await button(ana, "Abrir a sala").click();
  await expect(card(ana)).toBeVisible();
  await walkTo(ana, { x: 850, y: 262 }, ["x", "y"]);
  await leaveMeetingRoom(ana);
  await expect(card(ana)).toHaveCount(0);
});

test("quem entra na sala vê a TV e o quadro piscarem por um instante, e o foco do teclado não põe borda nos itens do quadro (#150)", async () => {
  office = await startOffice();
  const ana = await office.login(await office.account("ana"));
  expect(await wallHints(ana)).toBe(0);
  await enterMeetingRoom(ana);
  // Da porta, os dois ainda estão fora da tela: eles esperam aparecer para piscar.
  expect((await tv(ana)).y).toBeLessThan(0);
  await ana.waitForTimeout(3_000);
  expect(await wallHints(ana)).toBe(0);
  await walkTo(ana, { x: 850, y: 170 }, ["x", "y"]);
  await expect.poll(() => wallHints(ana)).toBe(2);
  await expect.poll(() => wallHints(ana)).toBe(0);

  await openWallBoard(ana);
  const board = ana.getByRole("dialog", { name: "Quadro branco" });
  await expect(board).toBeVisible();
  const focused = () => ana.evaluate(() => ({ inBoard: document.activeElement?.closest('[role="dialog"]') != null, ring: getComputedStyle(document.activeElement!).outlineStyle }));
  await expect.poll(focused).toEqual({ inBoard: true, ring: "none" });
  for (let step = 0; step < 6; step++) {
    await ana.keyboard.press("ArrowDown");
    expect(await focused()).toEqual({ inBoard: true, ring: "none" });
  }
});

test("num mapa próprio sem TV nem quadro na parede, os botões da sala ficam no alto (#150)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-e2e-sem-tv-"));
  try {
    const map = JSON.parse(readFileSync(join(MAPS, "office.tmj"), "utf8")) as { layers: { objects?: { type: string; name: string; properties?: { value: unknown }[] }[] }[] };
    for (const layer of map.layers) layer.objects = layer.objects?.filter((one) => one.type !== "board" && one.name !== "tv" && !one.properties?.some(({ value }) => value === "tv"));
    writeFileSync(join(dir, "office.tmj"), JSON.stringify(map));
    copyFileSync(join(MAPS, "office.png"), join(dir, "office.png"));
    office = await startOffice({ mapFile: join(dir, "office.tmj") });
    const ana = await office.login(await office.account("ana"));
    expect(await tv(ana)).toBeUndefined();
    await enterMeetingRoom(ana);
    await button(ana, "Iniciar reunião").click();
    await expect(card(ana)).toContainText("Sua reunião");
    await button(ana, "Encerrar").click();
    await expect(button(ana, "Iniciar reunião")).toBeVisible();
    await button(ana, "Quadro").click();
    await expect(ana.getByRole("dialog", { name: "Quadro branco" })).toBeVisible();
  } finally {
    await office?.stop();
    office = undefined;
    rmSync(dir, { recursive: true, force: true });
  }
});
