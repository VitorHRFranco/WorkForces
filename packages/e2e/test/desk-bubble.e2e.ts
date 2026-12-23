import { expect, test, type Page } from "@playwright/test";
import { deskSpot, startOffice, stays, waitArrived, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { position(): { x: number; y: number }; positionOf(name: string): { x: number; y: number } | null; deskAreas(): { deskId: string; closed: boolean }[]; myDeskId(): string | null } };
const at = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.position());
const seen = (page: Page, name: string) => page.evaluate((who) => (window as unknown as Hook).__workforces.positionOf(who), name);
const areas = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.deskAreas());

test("a bolha da mesa: área à vista de perto; fechada, quem está dentro fica e quem saiu não volta (#109)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));
  const deskId = (await anaPage.evaluate(() => (window as unknown as Hook).__workforces.myDeskId()))!;
  const { zone } = office.map.desks.find((desk) => desk.id === deskId)!;
  const bottom = zone.y + zone.height;
  const inside = deskSpot(office.map, deskId);

  // De longe, nada; dentro, a área aparece aberta.
  expect(await areas(biaPage)).toEqual([]);
  await walkTo(biaPage, inside);
  await expect.poll(() => areas(biaPage)).toEqual([{ deskId, closed: false }]);
  await biaPage.screenshot({ path: "test-results/mesa-aberta.png" });

  // Ana fecha de longe: bia continua dentro.
  await anaPage.getByRole("button", { name: "Escritório", exact: true }).click();
  await anaPage.getByRole("button", { name: "Mesa: aberta" }).click();
  await expect.poll(() => areas(biaPage)).toEqual([{ deskId, closed: true }]);
  await stays(async () => (await at(biaPage)).y <= bottom, true);

  // Saiu: segurando a seta para cima, para na borda, e ana também a vê do lado de fora.
  const outside = { x: inside.x, y: bottom + 30 };
  await walkTo(biaPage, outside, ["y"]);
  await biaPage.keyboard.down("ArrowUp");
  await biaPage.waitForTimeout(2_000);
  await biaPage.keyboard.up("ArrowUp");
  const stopped = await at(biaPage);
  // A borda de baixo já é fora, e o que vale é a posição arredondada.
  expect(Math.round(stopped.y)).toBeGreaterThanOrEqual(bottom);
  expect(stopped.y).toBeLessThan(outside.y);
  await waitArrived(anaPage, "bia", stopped);
  expect(Math.round((await seen(anaPage, "bia"))!.y)).toBeGreaterThanOrEqual(bottom);
  await biaPage.screenshot({ path: "test-results/mesa-fechada.png" });

  // A dona entra com ela fechada; quando abre, bia entra de novo.
  await walkTo(anaPage, inside);
  await anaPage.getByRole("button", { name: "Mesa: fechada" }).click();
  await expect.poll(() => areas(biaPage)).toEqual([{ deskId, closed: false }]);
  await walkTo(biaPage, inside, ["y"]);
  expect((await at(biaPage)).y).toBeLessThan(bottom);
});
