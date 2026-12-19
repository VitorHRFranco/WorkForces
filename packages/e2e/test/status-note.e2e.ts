import { expect, test, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { personScreenPoint(name: string): { x: number; y: number } | null; hoverTip(): string | null } };
const hoverTip = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTip());

async function openPeople(page: Page) {
  const panel = page.getByRole("dialog", { name: "Quem está aqui" });
  if (!(await panel.isVisible())) await page.locator(".office-online").click();
  await expect(panel).toBeVisible();
  return panel;
}

test("recado no status: escrever pelo menu, ver no painel e ao passar o mouse, apagar (#77)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));

  // Ana escreve o recado pelo menu Escritório.
  await anaPage.getByRole("button", { name: "Escritório", exact: true }).click();
  await anaPage.getByRole("button", { name: "Recado", exact: true }).click();
  const field = anaPage.getByRole("dialog", { name: "Recado" });
  const input = field.getByRole("textbox", { name: "Recado" });
  // Passar de 60 caracteres avisa e não salva; a contagem continua à vista.
  await input.fill("a".repeat(61));
  await expect(field.getByRole("alert")).toHaveText("O recado pode ter até 60 caracteres.");
  await expect(field.locator(".status-note-count")).toHaveText("61/60");
  await expect(field.getByRole("button", { name: "Salvar recado" })).toBeDisabled();
  await input.fill("  almoçando, volto 14h  ");
  await expect(field.getByRole("alert")).toHaveCount(0);
  await field.getByRole("button", { name: "Salvar recado" }).click();
  await expect(field).toHaveCount(0);

  // Bia vê o recado abaixo de ana no painel.
  const biaPanel = await openPeople(biaPage);
  const anaLine = biaPanel.locator(".person-line", { hasText: "ana" });
  await expect(anaLine.locator(".person-note")).toHaveText("Recado: almoçando, volto 14h");
  await biaPage.keyboard.press("Escape");

  // Passar o mouse em ana mostra a dica com o recado.
  await expect.poll(() => biaPage.evaluate(() => (window as unknown as Hook).__workforces.personScreenPoint("ana"))).not.toBeNull();
  const point = (await biaPage.evaluate(() => (window as unknown as Hook).__workforces.personScreenPoint("ana")))!;
  await biaPage.mouse.move(point.x, point.y);
  await expect.poll(() => hoverTip(biaPage)).toBe("almoçando, volto 14h");
  await biaPage.mouse.move(5, 5);
  await expect.poll(() => hoverTip(biaPage)).toBeNull();

  // No menu de ana, o mini mostra o recado; "Apagar recado" some com ele nos dois.
  await anaPage.getByRole("button", { name: "Escritório", exact: true }).click();
  await anaPage.getByRole("button", { name: "Recado: almoçando, volto 14h", exact: true }).click();
  await anaPage.getByRole("dialog", { name: "Recado" }).getByRole("button", { name: "Apagar recado" }).click();
  const biaPanel2 = await openPeople(biaPage);
  await expect(biaPanel2.locator(".person-line", { hasText: "ana" }).locator(".person-note")).toHaveCount(0);
  const anaPanel = await openPeople(anaPage);
  await expect(anaPanel.locator(".person-note")).toHaveCount(0);
});
