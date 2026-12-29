import { expect, test } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";
import { GRID, HUGE, cellPoint, command, dragCells, openOwn, recordCopies, rows, wheel } from "./support/terminal-mouse.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

for (const [name, size, grid] of [["edu", "tamanho normal", GRID], ["eva", "grade encolhida", HUGE]] as const) {
  test(`selecionar e soltar copia, com os segredos mascarados (${size}) (#170)`, async () => {
    const owner = await office.account(name);
    const page = await office.login(owner);
    await office.startAgent(owner, undefined, grid);
    const panel = await openOwn(page);
    const copies = await recordCopies(page);
    await dragCells(page, panel, grid, 0, 2, 20);
    await copies.expectLast("agente de brinquedo");
    await expect(panel.getByText("Copiado", { exact: true })).toBeVisible();
    await expect(panel.getByText("Copiado", { exact: true })).toHaveCount(0);
    // O token de teste já chega mascarado ao painel: não há como copiá-lo inteiro.
    await dragCells(page, panel, grid, 2, 0, 60);
    await copies.expectLast(/^token de teste: •+$/);
    // O segundo clique escolhe a palavra.
    const word = await cellPoint(panel, grid, 7, 1);
    await page.mouse.dblclick(word.x, word.y);
    await copies.expectLast("src/loja.ts");
    // Um pedaço vazio da tela não troca o que a pessoa já tinha copiado.
    const before = await copies.all();
    await dragCells(page, panel, grid, 20, 5, 40);
    await page.waitForTimeout(300);
    expect(await copies.all()).toEqual(before);
  });
}

test("Ctrl+C copia o que está selecionado e só interrompe sem seleção; Ctrl+Shift+C nunca interrompe (#170)", async () => {
  const fabi = await office.account("fabi");
  const page = await office.login(fabi);
  await office.startAgent(fabi);
  const panel = await openOwn(page);
  const copies = await recordCopies(page);
  // "medir" mostra cada tecla que chega ao programa.
  await command(page, panel, "medir");
  await expect(rows(panel)).toContainText("medindo");
  await dragCells(page, panel, GRID, 0, 0, 6);
  await copies.expectLast("medindo");
  await page.keyboard.press("Control+Shift+C");
  await expect.poll(async () => (await copies.all()).length).toBe(2);
  await page.keyboard.press("Control+C");
  await expect.poll(async () => (await copies.all()).length).toBe(3);
  expect(await copies.all()).toEqual(["medindo", "medindo", "medindo"]);
  await page.keyboard.press("Control+Shift+C");
  await page.waitForTimeout(300);
  await expect(rows(panel)).not.toContainText("tecla");
  // O primeiro Ctrl+C tirou a seleção: o segundo chega ao programa.
  await page.keyboard.press("Control+C");
  await expect(rows(panel)).toContainText("tecla 1:");
  expect(await copies.all()).toHaveLength(3);
});

test("com a tela mexendo, a seleção fica até soltar e copia o que está na tela (#170)", async () => {
  const gil = await office.account("gil");
  const page = await office.login(gil);
  await office.startAgent(gil);
  const panel = await openOwn(page);
  const copies = await recordCopies(page);
  await command(page, panel, "medir mexendo");
  await expect(rows(panel)).toContainText("medindo");
  await dragCells(page, panel, GRID, 9, 0, 30, () => page.waitForTimeout(800));
  await copies.expectLast(/^volta \d+ volta \d+/);
});

test("no histórico, dá para selecionar e copiar enquanto o agente continua escrevendo (#170)", async () => {
  const iris = await office.account("iris");
  const page = await office.login(iris);
  await office.startAgent(iris);
  const panel = await openOwn(page);
  const copies = await recordCopies(page);
  await command(page, panel, "historico");
  await expect(rows(panel)).toContainText("recebi: historico");
  await command(page, panel, "aos poucos");
  await expect(rows(panel)).toContainText("trecho 2");
  await wheel(page, panel, -10);
  await expect(panel.getByRole("button", { name: "Voltar ao fim" })).toBeVisible();
  // O arrasto dura mais que várias linhas novas, e a tela rolada não se mexe com elas.
  await dragCells(page, panel, GRID, 4, 0, 8, () => page.waitForTimeout(1_000));
  await copies.expectLast(/^linha \d+$/);
  // Rolar com o texto selecionado põe outro texto no lugar: a seleção sai.
  await expect(panel.locator(".xterm-selection div")).not.toHaveCount(0);
  await wheel(page, panel, -1);
  await expect(panel.locator(".xterm-selection div")).toHaveCount(0);
});

test("no CI: o texto selecionado chega à área de transferência de verdade (#170)", async () => {
  // Fora do CI, a área de transferência é de quem está usando o computador.
  test.skip(!process.env.CI, "só no CI");
  const hugo = await office.account("hugo");
  const page = await office.login(hugo);
  await office.startAgent(hugo);
  const panel = await openOwn(page);
  await dragCells(page, panel, GRID, 0, 2, 20);
  await expect(panel.getByText("Copiado", { exact: true })).toBeVisible();
  expect(await office.appFor(page).evaluate(({ clipboard }) => clipboard.readText())).toBe("agente de brinquedo");
});
