import { expect, test } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { choosing(): boolean; myDeskId(): string | null; deskScreenPoint(id: string): { x: number; y: number } | null } };

test("a primeira entrada pede a mesa; dá para voltar sem escolher, e escolher entra de fato (#68)", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana, undefined, undefined, { pickDesk: false });
  await expect(page.getByText("Escolha sua mesa: clique numa mesa livre.")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as Hook).__workforces.choosing())).toBe(true);
  // Escolhendo, o painel de pessoas fica desligado (#69), e sozinha a linha não diz "0 pessoas online".
  const online = page.locator(".office-online");
  await expect(online).toBeDisabled();
  await expect(online).toHaveText("ninguém online");

  // Sem escolher, volta aos escritórios.
  await page.getByRole("button", { name: "Voltar aos escritórios" }).click();
  await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();

  // De novo: clicar numa mesa livre entra.
  await page.getByRole("button", { name: /^Continuar/ }).click();
  await page.waitForFunction(() => "__workforces" in window && (window as unknown as Hook).__workforces.choosing());
  const point = (await page.evaluate(() => (window as unknown as Hook).__workforces.deskScreenPoint("mesa-3")))!;
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.myDeskId())).toBe("mesa-3");
  await expect(page.getByText("Escolha sua mesa: clique numa mesa livre.")).toBeHidden();
  await expect(online).toBeEnabled();
  await expect(online).toHaveText("1 pessoa online");
});
