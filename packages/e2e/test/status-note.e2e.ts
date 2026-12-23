import { expect, test, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { personScreenPoint(name: string): { x: number; y: number } | null; hoverTip(): string | null; deskNoteOf(owner: string): string | null } };
const hoverTip = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTip());
const deskNote = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.deskNoteOf("ana"));

async function openPeople(page: Page) {
  const panel = page.getByRole("dialog", { name: "Quem está aqui" });
  if (!(await panel.isVisible())) await page.locator(".office-online").click();
  await expect(panel).toBeVisible();
  return panel;
}

test("recado no status: escrever pelo menu, ver na mesa só em Ausente, apagar (#77, #105)", async () => {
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

  // Disponível: o recado fica guardado, e ninguém o vê. O mini de ana mostra que há um pronto.
  await anaPage.getByRole("button", { name: "Escritório", exact: true }).click();
  await expect(anaPage.getByRole("button", { name: "Recado: almoçando, volto 14h", exact: true })).toBeVisible();
  expect(await deskNote(biaPage)).toBeNull();

  // Com a janela fora da tela, ana fica Ausente: o recado aparece na mesa dela, e só lá.
  await office.setWindowShown(anaPage, false);
  await expect.poll(() => deskNote(biaPage)).toBe("almoçando, volto 14h");
  await expect(await openPeople(biaPage)).not.toContainText("almoçando");
  await biaPage.keyboard.press("Escape");
  const point = (await biaPage.evaluate(() => (window as unknown as Hook).__workforces.personScreenPoint("ana")))!;
  await biaPage.mouse.move(point.x, point.y);
  // O mouse na pessoa oferece cutucar (#110), e não mostra o recado.
  await expect.poll(() => hoverTip(biaPage)).toBe("Cutucar ana");

  // De volta, ele some sozinho e continua guardado; "Apagar recado" o tira de vez.
  await office.setWindowShown(anaPage, true);
  await expect.poll(() => deskNote(biaPage)).toBeNull();
  await anaPage.getByRole("button", { name: "Recado: almoçando, volto 14h", exact: true }).click();
  await anaPage.getByRole("dialog", { name: "Recado" }).getByRole("button", { name: "Apagar recado" }).click();
  await anaPage.getByRole("button", { name: "Escritório", exact: true }).click();
  await expect(anaPage.getByRole("button", { name: "Recado", exact: true })).toBeVisible();
});
