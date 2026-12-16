import { expect, test } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

// #39: sem escolha salva, o app segue o idioma do sistema (português se o Windows é português; inglês nos outros).
// A troca pelas bandeiras do menu inicial (#40) vale na hora, fica no perfil e manda na próxima abertura, mesmo contra o idioma
// do sistema.
test("idioma do sistema na primeira vez, e a troca fica salva", async () => {
  const { app, page, dataDir } = await office.launchApp({ lang: null });
  const system = await app.evaluate(({ app: electron }) => electron.getPreferredSystemLanguages());
  const startsInPortuguese = system[0]?.toLowerCase().startsWith("pt") ?? false;
  const [first, other] = startsInPortuguese ? (["Português", "English"] as const) : (["English", "Português"] as const);
  const customize = { English: "Customize", Português: "Personalizar" } as const;
  const languageButton = { English: "Language", Português: "Idioma" } as const;

  await expect(page.getByText(customize[first], { exact: true })).toBeVisible();
  await page.getByRole("button", { name: languageButton[first], exact: true }).click();
  await expect(page.getByRole("button", { name: first, exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: other, exact: true }).click();
  await expect(page.getByText(customize[other], { exact: true })).toBeVisible();
  // As bandeiras recolhem depois da escolha; abertas de novo, a marcada é a nova.
  await expect(page.getByRole("button", { name: other, exact: true })).toBeHidden();
  await page.getByRole("button", { name: languageButton[other], exact: true }).click();
  await expect(page.getByRole("button", { name: other, exact: true })).toHaveAttribute("aria-pressed", "true");
  await office.closeApp(app);

  const again = await office.launchApp({ dataDir, lang: null });
  await expect(again.page.getByText(customize[other], { exact: true })).toBeVisible();
  await office.closeApp(again.app);
});

test("o idioma se escolhe só no menu inicial: o menu Escritório não tem Idioma", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  await expect(page.getByRole("button", { name: "Menu (Esc)", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Idioma/ })).toHaveCount(0);
});
