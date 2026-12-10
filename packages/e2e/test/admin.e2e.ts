import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, pickFirstFreeDesk, startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice({ admins: ["dona"] });
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { freeDeskIds(): string[] } };
const freeDesks = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.freeDeskIds());

async function openPeople(page: Page) {
  const panel = page.getByRole("dialog", { name: "Quem está aqui" });
  if (!(await panel.isVisible())) await page.locator(".office-online").click();
  await expect(panel).toBeVisible();
  return panel;
}

test("administração pelo painel: a dona promove, a admin expulsa e bane, nunca contra a dona, e desbane (#71)", async () => {
  const dona = await office.account("dona");
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  const donaPage = await office.login(dona);
  const anaPage = await office.login(ana);
  const biaPage = await office.login(bia);

  // Quem não é admin vê o painel como antes: sem botões nem "Banidos".
  const anaPanel = await openPeople(anaPage);
  await expect(anaPanel.locator(".person-admin-button")).toHaveCount(0);
  await expect(anaPanel.getByRole("button", { name: /Banidos/ })).toHaveCount(0);
  await expect(anaPanel.locator(".role-owner")).toHaveText("dono");

  // A dona promove ana.
  const donaPanel = await openPeople(donaPage);
  await donaPanel.getByRole("button", { name: "Promover ana a admin" }).click();
  await expect(donaPanel.getByRole("button", { name: "Tirar admin de ana" })).toBeVisible();

  // Ana vira admin sem reentrar: botões em bia, nenhum na dona.
  await expect(anaPanel.getByRole("button", { name: "Expulsar bia" })).toBeVisible();
  await expect(anaPanel.getByRole("button", { name: "Expulsar dona" })).toHaveCount(0);
  await expect(anaPanel.getByRole("button", { name: "Banidos (0)" })).toBeVisible();

  // Ana expulsa bia, confirmando.
  const biaDesk = await biaPage.evaluate(() => (window as unknown as { __workforces: { myDeskId(): string | null } }).__workforces.myDeskId());
  expect(biaDesk).not.toBeNull();
  await anaPanel.getByRole("button", { name: "Expulsar bia" }).click();
  await anaPage.getByRole("button", { name: "Expulsar", exact: true }).click();
  await expect(biaPage.getByRole("alert")).toContainText("Um administrador tirou você deste escritório");
  await expect.poll(() => freeDesks(anaPage)).toContain(biaDesk);

  // Bia volta com a senha e escolhe outra mesa; ana bane.
  await biaPage.getByRole("button", { name: "Voltar aos escritórios" }).click();
  await biaPage.getByRole("button", { name: /^Continuar em / }).click();
  // A sessão foi esquecida sem o aviso de "sessão expirada": é a tela de entrar comum.
  await expect(biaPage.getByRole("textbox", { name: "Senha" })).toBeVisible();
  await expect(biaPage.getByText("Sua sessão expirou")).toHaveCount(0);
  await biaPage.getByRole("textbox", { name: "Senha" }).fill(PASSWORD);
  await biaPage.getByRole("button", { name: "Entrar", exact: true }).click();
  await biaPage.waitForFunction(() => "__workforces" in window);
  await pickFirstFreeDesk(biaPage);
  const anaPanel2 = await openPeople(anaPage);
  await anaPanel2.getByRole("button", { name: "Banir bia" }).click();
  await anaPage.getByRole("button", { name: "Banir", exact: true }).click();
  await expect(biaPage.getByRole("alert")).toContainText("Um administrador baniu a sua conta");

  // "Banidos (1)" lista bia, e desbanir a tira da lista.
  const anaPanel3 = await openPeople(anaPage);
  await anaPanel3.getByRole("button", { name: "Banidos (1)" }).click();
  const modal = anaPage.getByRole("dialog", { name: "Contas banidas" });
  await expect(modal).toContainText("bia");
  await modal.getByRole("button", { name: "Desbanir bia" }).click();
  await expect(modal).toContainText("Ninguém banido.");

  // A dona tira o admin de ana: os botões somem na hora.
  await anaPage.keyboard.press("Escape");
  const anaPanel4 = await openPeople(anaPage);
  await expect(anaPanel4.getByRole("button", { name: /Banidos/ })).toBeVisible();
  await (await openPeople(donaPage)).getByRole("button", { name: "Tirar admin de ana" }).click();
  await expect(anaPanel4.getByRole("button", { name: /Banidos/ })).toHaveCount(0);
});
