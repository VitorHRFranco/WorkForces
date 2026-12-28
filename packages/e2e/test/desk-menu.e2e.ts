import { expect, test, type Page } from "@playwright/test";
import type { Point } from "@workforces/protocol";
import { positionOf, startOffice, stays, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice({ admins: ["dona"] });
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { myDeskId(): string | null; freeDeskIds(): string[]; deskScreenPoint(id: string): Point | null; view(): { zoom: number } } };
const deskOf = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.myDeskId());
const freeDesks = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.freeDeskIds());

/** Afasta até o mapa inteiro caber na janela: qualquer mesa pode ser clicada de onde a pessoa está. */
async function zoomOut(page: Page): Promise<void> {
  await page.keyboard.press("-");
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.view().zoom)).toBe(1);
}

async function rightClickDesk(page: Page, deskId: string): Promise<void> {
  const at = (await page.evaluate((id) => (window as unknown as Hook).__workforces.deskScreenPoint(id), deskId))!;
  await page.mouse.click(at.x, at.y, { button: "right" });
}

const menuOf = (page: Page, name: string) => page.getByRole("group", { name: `Mesa de ${name}` });

test("botão direito na mesa: a dona expulsa, com a pessoa no escritório ou fora dele (#164)", async () => {
  const donaPage = await office.login(await office.account("dona"));
  const biaPage = await office.login(await office.account("bia"));
  const donaDesk = (await deskOf(donaPage))!;
  const biaDesk = (await deskOf(biaPage))!;
  await zoomOut(donaPage);
  await zoomOut(biaPage);

  // Quem não é admin não abre nada; a dona, na própria mesa, também não.
  await rightClickDesk(biaPage, donaDesk);
  await stays(() => menuOf(biaPage, "dona").count(), 0, 500);
  await rightClickDesk(donaPage, donaDesk);
  await stays(() => menuOf(donaPage, "dona").count(), 0, 500);

  // Com bia no escritório: o menu abre, e o Esc fecha só ele.
  await rightClickDesk(donaPage, biaDesk);
  const menu = menuOf(donaPage, "bia");
  await expect(menu).toBeVisible();
  await expect(menu.getByText("Fora do escritório agora")).toHaveCount(0);
  await donaPage.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(donaPage.getByRole("dialog", { name: "Pausa" })).toHaveCount(0);

  // Bia fecha o app: a mesa continua dela, e o menu diz que ela está fora.
  await office.closeApp(office.appFor(biaPage));
  await expect.poll(() => positionOf(donaPage, "bia")).toBeNull();
  expect(await freeDesks(donaPage)).not.toContain(biaDesk);
  await rightClickDesk(donaPage, biaDesk);
  await expect(menu.getByText("Fora do escritório agora")).toBeVisible();
  await donaPage.screenshot({ path: "test-results/mesa-menu.png" });

  await menu.getByRole("button", { name: "Expulsar bia" }).click();
  const confirm = donaPage.getByRole("dialog", { name: "Expulsar bia?" });
  await expect(confirm).toContainText("bia perde a mesa e pode voltar com a senha.");
  await confirm.getByRole("button", { name: "Expulsar", exact: true }).click();
  await expect.poll(() => freeDesks(donaPage)).toContain(biaDesk);
});

test("quem deixa de ser admin com o menu aberto o perde, e ele não volta sozinho se a pessoa virar admin de novo (#164)", async () => {
  const own = await startOffice({ admins: ["dona"] });
  try {
    const donaPage = await own.login(await own.account("dona"));
    const biaPage = await own.login(await own.account("bia"));
    const caioPage = await own.login(await own.account("caio"));
    const caioDesk = (await deskOf(caioPage))!;
    await own.closeApp(own.appFor(caioPage));
    await expect.poll(() => positionOf(biaPage, "caio")).toBeNull();
    await zoomOut(biaPage);

    await donaPage.locator(".office-online").click();
    const panel = donaPage.getByRole("dialog", { name: "Quem está aqui" });
    const promote = panel.getByRole("button", { name: "Promover bia a admin" });
    const demote = panel.getByRole("button", { name: "Tirar admin de bia" });
    await promote.click();
    await expect(demote).toBeVisible();

    const menu = menuOf(biaPage, "caio");
    await expect(async () => {
      await rightClickDesk(biaPage, caioDesk);
      await expect(menu).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await demote.click();
    await expect(menu).toHaveCount(0);
    await promote.click();
    await expect(demote).toBeVisible();
    await stays(() => menu.count(), 0, 1_000);
  } finally {
    await own.stop();
  }
});
