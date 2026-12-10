import { expect, test } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

test("Sugestões de @menção: leitor de tela acompanha a escolhida e o Enter de um IME não escolhe nome (#64)", async () => {
  const ana = await office.account("ana");
  const bia = await office.account("bianca");
  const page = await office.login(ana);
  await office.login(bia);
  await page.keyboard.press("Enter");
  const field = page.getByRole("combobox", { name: "Mensagem" });
  await expect(field).toHaveAttribute("aria-expanded", "false");

  await field.pressSequentially("oi @bi");
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  await expect(field).toHaveAttribute("aria-expanded", "true");
  await expect(field).toHaveAttribute("aria-controls", (await list.getAttribute("id"))!);
  const active = await field.getAttribute("aria-activedescendant");
  await expect(page.locator(`#${active}`)).toHaveText("@bianca");
  await expect(page.locator(`#${active}`)).toHaveAttribute("aria-selected", "true");

  // O Enter que confirma a composição de um IME (japonês, chinês, IBus) é do IME, não da lista.
  await field.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await field.dispatchEvent("keydown", { key: "Process", keyCode: 229 });
  await expect(field).toHaveValue("oi @bi");
  await expect(list).toBeVisible();

  await field.press("Enter");
  await expect(field).toHaveValue("oi @bianca ");
  await expect(field).toHaveAttribute("aria-expanded", "false");
});
