import { expect, test, type Page } from "@playwright/test";
import { Appearance, LEGACY, appearanceKey, isSkirt, type AppBridge } from "@workforces/protocol";
import { deskSpot, positionOf, startOffice, waitArrived, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type HookWindow = { __workforces: { appearanceKeyOf(name: string): string | null } };
type BridgeWindow = { workforces: AppBridge };

/** O `appearanceKey` do que a cena dessa página mostra para a pessoa. */
function keyOf(page: Page, name: string): Promise<string | null> {
  return page.evaluate((who) => (window as unknown as HookWindow).__workforces.appearanceKeyOf(who), name);
}

/** O personagem guardado no perfil do app dessa página. */
function profileOf(page: Page): Promise<Appearance | null> {
  return page.evaluate(() => (window as unknown as BridgeWindow).workforces.appearance.get());
}

test("primeira vez: o Personalizar abre antes da tela inicial, pede um nome válido e grava o personagem e o nome", async () => {
  const { app, page } = await office.launchApp({ profile: null });
  await expect(page.getByRole("heading", { name: "Seu personagem" })).toBeVisible();
  const done = page.getByRole("button", { name: "Pronto" });
  await expect(done).toBeDisabled();
  await page.getByLabel(/Seu nome/).fill("Ana Silva");
  await expect(done).toBeDisabled();
  await page.getByLabel(/Seu nome/).fill("ana");
  await done.click();
  await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();
  expect(Appearance.safeParse(await profileOf(page)).success).toBe(true);
  expect(await page.evaluate(() => (window as unknown as BridgeWindow).workforces.name.get())).toBe("ana");
  await office.closeApp(app);
});

test("Outra cor: o que o seletor escolhe fica no campo enquanto arrasta, e a última cor é a que vale", async () => {
  const { app, page } = await office.launchApp({ profile: null });
  await page.getByRole("button", { name: "Cabelo", exact: true }).click();
  await page.getByRole("button", { name: "Cor", exact: true }).click();
  const input = page.getByLabel("Outra cor: Cabelo");
  // O seletor do Chromium escreve a cor no campo e dispara "input" a cada movimento; a tela não pode desfazer essa escrita.
  const seen = await input.evaluate(async (element: HTMLInputElement) => {
    const values: string[] = [];
    for (const color of ["#112233", "#224466", "#336699", "#4488cc"]) {
      element.value = color;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 30));
      values.push(element.value);
    }
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return values;
  });
  expect(seen).toEqual(["#112233", "#224466", "#336699", "#4488cc"]);
  await page.getByLabel(/Seu nome/).fill("ana");
  await page.getByRole("button", { name: "Pronto" }).click();
  await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();
  expect((await profileOf(page))?.hair.color).toBe("#4488cc");
  await office.closeApp(app);
});

test("no escritório: Personalizar troca o personagem para todos, e Cancelar não muda nada", async () => {
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  const anaPage = await office.login(ana);
  const biaPage = await office.login(bia);
  await expect.poll(() => keyOf(biaPage, "ana")).toBeTruthy();

  // Corpo Masculino, penteado Topete, parte de cima em cor livre e gravata-borboleta.
  await anaPage.getByRole("button", { name: "Personalizar" }).click();
  const dialog = anaPage.getByRole("dialog", { name: "Personalizar" });
  const tab = (name: string) => dialog.getByRole("button", { name, exact: true }).click();
  await tab("Masculino");
  await tab("Cabelo");
  await tab("Curtos");
  await tab("Topete");
  await tab("Roupa"); // a sub-parte "Parte de cima" é a padrão
  await tab("Cor");
  await dialog.getByLabel("Outra cor: Parte de cima").fill("#3a7d44");
  await tab("Extras");
  await tab("Gravata");
  await tab("Com");
  await dialog.getByRole("button", { name: "Pronto" }).click();
  await expect(dialog).toBeHidden();

  const saved = await profileOf(anaPage);
  expect(saved).toMatchObject({ body: "masculine", hair: { style: "short-04" }, top: { color: "#3a7d44" } });
  expect(saved!.bowtie).not.toBeNull();
  await expect.poll(() => keyOf(biaPage, "ana")).toBe(appearanceKey(saved!));

  // Cancelar: abre, troca o penteado, captura a tela e cancela; nada muda para bia nem no perfil.
  await anaPage.getByRole("button", { name: "Personalizar" }).click();
  // A barba é só do corpo Masculino: voltar ao Feminino tira a barba, e a aba Rosto avisa.
  await tab("Rosto");
  await tab("Barba aparada");
  await tab("Corpo");
  await tab("Feminino");
  await tab("Rosto");
  await expect(dialog.getByText("Só no corpo Masculino.")).toBeVisible();
  await tab("Cabelo"); // abre em Curtos, onde está o Topete
  await tab("Raspado");
  await anaPage.waitForTimeout(500); // a prévia remonta com o penteado novo antes da captura
  await anaPage.screenshot({ path: "test-results/personalizar.png" });
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toBeHidden();
  expect(await profileOf(anaPage)).toEqual(saved);
  expect(await keyOf(biaPage, "ana")).toBe(appearanceKey(saved!));

  // A camisa em cor livre, de frente, na tela de bia (ana perto da mesa-2; bia na entrada).
  const desk = deskSpot(office.map, "mesa-2");
  await walkTo(anaPage, desk);
  await walkTo(anaPage, { x: desk.x, y: desk.y + 32 });
  // A cena de bia mostra ana com atraso (a posição chega pelo servidor e é interpolada): espera ela chegar lá.
  const there = await positionOf(anaPage, "ana");
  if (!there) throw new Error("ana não está na própria cena");
  await waitArrived(biaPage, "ana", there);
  await biaPage.screenshot({ path: "test-results/personagem-livre.png" });
});

test("olhos, cabelo longo e um outfit: bia vê na hora, e continuam depois de recarregar (#128, #129)", async () => {
  const iris = await office.account("iris");
  const bia = await office.account("bia-2");
  const irisPage = await office.login(iris);
  const biaPage = await office.login(bia);
  await expect.poll(() => keyOf(biaPage, "iris")).toBeTruthy();
  const before = (await profileOf(irisPage))!;

  await irisPage.getByRole("button", { name: "Personalizar" }).click();
  const dialog = irisPage.getByRole("dialog", { name: "Personalizar" });
  const tab = (name: string) => dialog.getByRole("button", { name, exact: true }).click();
  await tab("Feminino");
  await tab("Cabelo");
  await tab("Longos");
  await tab("Longo ondulado");
  await tab("Rosto");
  await tab("Olhos: Verde");
  await tab("Outfits");
  await tab("Festivos");
  await tab("Suéter e rena");
  await expect(dialog.getByRole("button", { name: "Suéter e rena", exact: true })).toHaveAttribute("aria-pressed", "true");
  await irisPage.waitForTimeout(500); // a prévia e as miniaturas remontam antes da captura
  await irisPage.screenshot({ path: "test-results/personalizar-outfits.png" });
  await dialog.getByRole("button", { name: "Pronto" }).click();
  await expect(dialog).toBeHidden();

  const saved = (await profileOf(irisPage))!;
  expect(saved).toMatchObject({ body: "feminine", eyes: "Green", hair: { style: "long-05" }, top: { style: "christmas-sweater" }, legs: { style: "skirt-01" }, hat: { style: "reindeer" }, skin: before.skin });
  await expect.poll(() => keyOf(biaPage, "iris")).toBe(appearanceKey(saved));

  // A pessoa sai e volta: a conta e o perfil guardaram.
  await irisPage.reload();
  await irisPage.waitForFunction(() => "__workforces" in window);
  await expect.poll(() => keyOf(irisPage, "iris")).toBe(appearanceKey(saved));
  await expect.poll(() => keyOf(biaPage, "iris")).toBe(appearanceKey(saved));
});

test("Como eu estava devolve a roupa, e a saia só existe no Feminino (#128, #129)", async () => {
  const profile: Appearance = { ...LEGACY[0], body: "feminine", beard: null, legs: { style: "skirt-03", color: "Teal" }, hat: { style: "beanie", color: "Navy" } };
  const { app, page } = await office.launchApp({ name: "ana", profile });
  await page.getByRole("button", { name: "Personalizar", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Personalizar" });
  const option = (name: string) => dialog.getByRole("button", { name, exact: true });
  const tab = (name: string) => option(name).click();
  const done = async () => {
    await tab("Pronto");
    await expect(dialog).toBeHidden();
    return (await profileOf(page))!;
  };

  // O outfit troca tudo o que se veste, e "Como eu estava" traz de volta.
  await tab("Outfits");
  await expect(option("Como eu estava")).toHaveAttribute("aria-pressed", "true");
  await tab("Casual");
  await tab("Saia rodada");
  await expect(option("Como eu estava")).toHaveAttribute("aria-pressed", "false");
  await tab("Como eu estava");
  expect(appearanceKey(await done())).toBe(appearanceKey(profile));

  // No Feminino a saia está na lista; no Masculino ela vira calça na mesma cor, e nenhuma aparece.
  await page.getByRole("button", { name: "Personalizar", exact: true }).click();
  await tab("Roupa");
  await tab("Parte de baixo");
  await expect(option("Saia longa")).toHaveAttribute("aria-pressed", "true");
  await tab("Corpo");
  await tab("Masculino");
  await tab("Roupa"); // continua em "Parte de baixo"
  await expect(option("Calça")).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: /^Saia/ })).toHaveCount(0);
  await tab("Festivos");
  await expect(option("Calça com remendos")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Saia/ })).toHaveCount(0);
  await tab("Outfits");
  await expect(option("Saia social")).toHaveCount(0);
  const masculine = await done();
  expect(masculine.legs).toEqual({ style: "pants-03", color: "Teal" });
  expect(isSkirt(masculine.legs.style)).toBe(false);
  await office.closeApp(app);
});

test("tirar uma peça festiva deixa a pessoa em Festivos, sem pular de parte (#129)", async () => {
  const profile: Appearance = { ...LEGACY[0], body: "masculine", beard: "santa-beard", hat: { style: "reindeer", color: "Red" } };
  const { app, page } = await office.launchApp({ name: "ana", profile });
  await page.getByRole("button", { name: "Personalizar", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Personalizar" });
  const option = (name: string) => dialog.getByRole("button", { name, exact: true });
  const chosen = (name: string) => expect(option(name)).toHaveAttribute("aria-pressed", "true");

  // A tela abre em Festivos, onde está o que a pessoa usa, e continua ali.
  await option("Extras").click();
  await chosen("Festivos");
  await option("Nenhum").click();
  await chosen("Nenhum");
  await chosen("Festivos");

  await option("Rosto").click();
  await chosen("Festivos");
  await option("Nenhum").click();
  await chosen("Nenhum");
  await chosen("Festivos");

  await option("Outfits").click();
  await option("Festivos").click();
  await option("Bruxa").click();
  await option("Corpo").click();
  await option("Outfits").click();
  await chosen("Bruxa");
  await option("Como eu estava").click();
  await chosen("Como eu estava");
  await chosen("Festivos");
  await office.closeApp(app);
});

test("perfil que não grava: a primeira vez deixa continuar, e o Personalizar ainda cancela", async () => {
  const { app, page } = await office.launchApp({ profile: "broken" });
  await expect(page.getByRole("heading", { name: "Seu personagem" })).toBeVisible();
  await page.getByLabel(/Seu nome/).fill("ana");
  await page.getByRole("button", { name: "Pronto" }).click();
  await expect(page.getByRole("status")).toContainText("Não consegui salvar o personagem.");
  await expect(page.getByRole("status")).toContainText("Você pode tentar de novo ou continuar. O WorkForces pergunta de novo na próxima vez que abrir.");
  await page.getByRole("button", { name: "Continuar assim mesmo" }).click();
  await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();

  await page.getByRole("button", { name: "Personalizar", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Personalizar" });
  await dialog.getByLabel(/Seu nome/).fill("ana");
  await dialog.getByRole("button", { name: "Pronto" }).click();
  await expect(dialog.getByRole("status")).toContainText("Não consegui salvar o personagem.");
  await expect(dialog.getByRole("button", { name: "Pronto" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toBeHidden();
  await office.closeApp(app);
});

test("nome único: trocar no Personalizar vale para todos, entrar de novo é só com a senha, e o nome de outra pessoa dá senha errada", async () => {
  const eva = await office.account("eva");
  const fabi = await office.account("fabi");
  const evaPage = await office.login(eva);
  const fabiPage = await office.login(fabi);
  await expect.poll(() => keyOf(fabiPage, "eva")).toBeTruthy();

  await evaPage.getByRole("button", { name: "Personalizar" }).click();
  const dialog = evaPage.getByRole("dialog", { name: "Personalizar" });
  await dialog.getByLabel(/Seu nome/).fill("Gerente");
  await dialog.getByRole("button", { name: "Pronto" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => keyOf(fabiPage, "Gerente")).toBeTruthy();
  expect(await keyOf(fabiPage, "eva")).toBeNull();
  await expect(evaPage.locator(".office-status .who")).toHaveText("Gerente");

  // Outra pessoa com "Gerente" no perfil: a conta é da eva, então a senha dela não serve.
  const { app, page } = await office.launchApp({ name: "Gerente" });
  await page.getByRole("button", { name: "Entrar num escritório" }).click();
  const address = new URL(office.url);
  await page.getByRole("textbox", { name: "IP" }).fill(`http://${address.hostname}`);
  await page.getByRole("textbox", { name: "Porta" }).fill(address.port);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByText("Entrar como Gerente")).toBeVisible();
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill("outra-senha-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Senha errada.");
  await office.closeApp(app);
});

