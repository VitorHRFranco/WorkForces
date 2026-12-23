import { expect, test, type Page } from "@playwright/test";
import { positionOf, startOffice, stays, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { deskNoteOf(owner: string): string | null; voiceMarkOf(name: string): string | null } };
const seenByBia = (page: Page) =>
  page.evaluate(() => {
    const hook = (window as unknown as Hook).__workforces;
    return { note: hook.deskNoteOf("ana"), voice: hook.voiceMarkOf("ana") };
  });

/** Com os 60 caracteres que cabem. */
const NOTE = "em reunião com o cliente até 15h30, se urgente chame a Carla";

test("modo Ocupado: parado, calado e sem botões, até Voltar para Disponível (#106)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));
  const officeButton = anaPage.getByRole("button", { name: "Escritório", exact: true });

  await officeButton.click();
  await anaPage.getByRole("button", { name: "Recado", exact: true }).click();
  const field = anaPage.getByRole("dialog", { name: "Recado" });
  await field.getByRole("textbox", { name: "Recado" }).fill(NOTE);
  await field.getByRole("button", { name: "Salvar recado" }).click();
  await expect(field).toHaveCount(0);

  // A caminho da mesa de bia, ana fica Ocupada: para ali mesmo.
  await anaPage.locator(".office-online").click();
  await anaPage.locator("button.person-row", { hasText: "bia" }).click();
  await officeButton.click();
  await anaPage.getByRole("button", { name: "Disponível", exact: true }).click();
  const layer = anaPage.getByRole("dialog", { name: "Você está no modo ocupado" });
  const back = layer.getByRole("button", { name: "Voltar para Disponível" });
  await expect(layer).toBeVisible();
  await expect(back).toBeFocused();
  await anaPage.waitForTimeout(300); // o último passo que já estava a caminho
  const stopped = await positionOf(anaPage, "ana");
  await stays(() => positionOf(anaPage, "ana"), stopped, 1_500);

  // Nada mais responde: nem os botões, nem o Esc, nem andar.
  await expect(anaPage.locator(".corner-stack")).toBeHidden();
  await expect(anaPage.locator(".office-online")).toBeHidden();
  await expect(anaPage.locator(".voice-bar")).toBeHidden();
  await anaPage.screenshot({ path: "test-results/ocupado.png" });
  await anaPage.keyboard.press("Escape");
  await expect(layer).toBeVisible();
  await anaPage.keyboard.down("w");
  await stays(() => positionOf(anaPage, "ana"), stopped);
  await anaPage.keyboard.up("w");

  // Para os outros: o recado na mesa e a marca de quem não ouve.
  await expect.poll(() => seenByBia(biaPage)).toEqual({ note: NOTE, voice: "deaf" });
  // Bia vai até a mesa de ana: a captura mostra o recado mais comprido inteiro.
  await biaPage.locator(".office-online").click();
  await biaPage.locator("button.person-row", { hasText: "ana" }).click();
  await biaPage.waitForTimeout(4_000);
  await biaPage.screenshot({ path: "test-results/ocupado-recado-na-mesa.png" });

  // Uma menção chega em silêncio e só aparece na volta.
  await biaPage.keyboard.press("Enter");
  const message = biaPage.getByRole("combobox", { name: "Mensagem" });
  await message.fill("@ana oi");
  await message.press("Enter");
  await stays(() => anaPage.locator(".wf-aviso").count(), 0);

  await back.click();
  await expect(layer).toHaveCount(0);
  await expect(anaPage.locator(".wf-aviso")).toHaveText("Enquanto você estava ocupado: 1 menção");
  await expect(officeButton).toBeVisible();
  await expect.poll(() => seenByBia(biaPage)).toEqual({ note: null, voice: null });
  await anaPage.keyboard.down("s");
  await expect.poll(() => positionOf(anaPage, "ana")).not.toEqual(stopped);
  await anaPage.keyboard.up("s");
});
