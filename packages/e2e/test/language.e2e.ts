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
// A troca no rodapé vale na hora, fica no perfil e manda na próxima abertura, mesmo contra o idioma do sistema.
test("idioma do sistema na primeira vez, e a troca fica salva", async () => {
  const { app, page, dataDir } = await office.launchApp({ lang: null });
  const system = await app.evaluate(({ app: electron }) => electron.getPreferredSystemLanguages());
  const startsInPortuguese = system[0]?.toLowerCase().startsWith("pt") ?? false;
  const [first, other] = startsInPortuguese ? (["Português", "English"] as const) : (["English", "Português"] as const);
  const customize = { English: "Customize", Português: "Personalizar" } as const;

  await expect(page.getByRole("button", { name: first, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(customize[first], { exact: true })).toBeVisible();

  await page.getByRole("button", { name: other, exact: true }).click();
  await expect(page.getByRole("button", { name: other, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(customize[other], { exact: true })).toBeVisible();
  await office.closeApp(app);

  const again = await office.launchApp({ dataDir, lang: null });
  await expect(again.page.getByText(customize[other], { exact: true })).toBeVisible();
  await office.closeApp(again.app);
});

test("o mini Idioma do menu Escritório troca a página na hora", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  await page.getByRole("button", { name: "Idioma: Português", exact: true }).click();
  // O menu fica aberto e já fala inglês; o post-it do menu também mudou de nome.
  await expect(page.getByRole("button", { name: "Language: English", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Office", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Credits", exact: true })).toBeVisible();
});
