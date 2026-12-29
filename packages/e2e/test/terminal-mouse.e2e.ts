import { expect, test, type Locator, type Page } from "@playwright/test";
import { deskSpot, startOffice, walkTo, type Office } from "./support/office.js";
import { clickCell, wheel } from "./support/terminal-mouse.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

const GRID = { cols: 100, rows: 30 };
/** Um terminal enorme: nem a menor letra cabe no painel, e a grade inteira encolhe. */
const HUGE = { cols: 220, rows: 70 };
const HISTORY = "Vendo o histórico";
const TO_END = "Voltar ao fim";
/** O item que o agente de brinquedo abre e fecha: linha 4, colunas 11 a 26 (na tela, a partir de 1). */
const ITEM = { col: 12, row: 3 };

const ownPanel = (page: Page) => page.getByRole("region", { name: "Meus agentes" });
const deskPanel = (page: Page) => page.getByRole("region", { name: "Terminal da mesa" });
const rows = (panel: Locator) => panel.locator(".xterm-rows");

async function openOwn(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Meus agentes" }).click();
  await expect(ownPanel(page)).toContainText("agente de brinquedo");
  return ownPanel(page);
}

async function command(page: Page, panel: Locator, text: string): Promise<void> {
  await panel.locator(".xterm").click();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

test("o dono rola o histórico; a etiqueta e a digitação voltam ao fim (#170)", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  await office.startAgent(ana);
  const panel = await openOwn(page);
  await command(page, panel, "historico");
  await expect(rows(panel)).toContainText("recebi: historico");
  await expect(rows(panel)).not.toContainText("linha 250");

  await wheel(page, panel, -10);
  await expect(rows(panel)).toContainText("linha 250");
  await expect(rows(panel)).not.toContainText("linha 300");
  const toEnd = panel.getByRole("button", { name: TO_END });
  await toEnd.click();
  await expect(rows(panel)).toContainText("linha 300");
  await expect(toEnd).toHaveCount(0);

  // O botão não tirou o foco: digitar continua chegando ao agente, e digitar também volta ao fim.
  await wheel(page, panel, -10);
  await expect(toEnd).toBeVisible();
  await page.keyboard.type("oi");
  await page.keyboard.press("Enter");
  await expect(rows(panel)).toContainText("recebi: oi");
  await expect(toEnd).toHaveCount(0);
  // Fechar o painel com a tela rolada também volta: ao reabrir, a tela está no fim.
  await wheel(page, panel, -10);
  await expect(toEnd).toBeVisible();
  await page.getByRole("button", { name: "Meus agentes" }).click();
  await page.getByRole("button", { name: "Meus agentes" }).click();
  await expect(rows(panel)).toContainText("recebi: oi");
  await expect(toEnd).toHaveCount(0);
});

for (const [name, size, grid] of [["dora", "tamanho normal", GRID], ["davi", "grade encolhida", HUGE]] as const) {
  test(`o programa que pede o mouse recebe a roda e o clique do dono (${size}) (#170)`, async () => {
    const owner = await office.account(name);
    const page = await office.login(owner);
    await office.startAgent(owner, undefined, grid);
    const panel = await openOwn(page);
    await command(page, panel, "mouse");
    await expect(rows(panel)).toContainText("[+] item fechado");
    if (grid === HUGE) await expect(panel.locator(".terminal-host .xterm")).toHaveAttribute("style", /scale\(/);

    await clickCell(page, panel, grid, ITEM.col, ITEM.row);
    await expect(rows(panel)).toContainText("[-] item aberto");
    // Uma célula antes do item, ou uma linha abaixo, não é nele.
    await clickCell(page, panel, grid, 9, ITEM.row);
    await clickCell(page, panel, grid, ITEM.col, ITEM.row + 1);
    await wheel(page, panel, 4);
    await expect(rows(panel)).toContainText("passos: 4");
    await expect(rows(panel)).toContainText("[-] item aberto");
    await wheel(page, panel, -6);
    await expect(rows(panel)).toContainText("passos: -2");
    await clickCell(page, panel, grid, ITEM.col + 13, ITEM.row);
    await expect(rows(panel)).toContainText("[+] item fechado");
    // Quem cuida da rolagem é o programa: não há histórico para voltar.
    await expect(panel.getByRole("button", { name: TO_END })).toHaveCount(0);
  });
}

test("o colega liberado rola e clica; quem só assiste vê a tela rolada e não mexe (#170)", async () => {
  test.setTimeout(150_000);
  const [caio, bia, carla] = [await office.account("caio"), await office.account("bia"), await office.account("carla")];
  const ownerPage = await office.login(caio);
  const deskId = await ownerPage.evaluate(() => (window as unknown as { __workforces: { myDeskId(): string } }).__workforces.myDeskId());
  const biaPage = await office.login(bia);
  const carlaPage = await office.login(carla);
  await office.startAgent(caio);
  const own = await openOwn(ownerPage);
  await command(ownerPage, own, "historico");
  await walkTo(biaPage, deskSpot(office.map, deskId));
  await walkTo(carlaPage, deskSpot(office.map, deskId));
  const biaPanel = deskPanel(biaPage);
  const carlaPanel = deskPanel(carlaPage);
  await expect(rows(carlaPanel)).toContainText("linha 300");
  await expect(rows(biaPanel)).toContainText("linha 300");

  // Sem permissão, a roda não faz nada.
  await wheel(carlaPage, carlaPanel, -10);
  await carlaPage.waitForTimeout(500);
  await expect(rows(own)).toContainText("linha 300");
  await expect(rows(carlaPanel)).toContainText("linha 300");

  await own.getByRole("button", { name: "Permitir uso de IA" }).click();
  await own.getByRole("button", { name: "bia", exact: true }).click();
  await expect(biaPanel).toContainText("Você pode digitar neste agente");
  await wheel(biaPage, biaPanel, -10);
  await expect(rows(biaPanel)).toContainText("linha 250");
  // A tela é uma só: todos veem o mesmo pedaço, e só quem pode mexer tem o botão.
  await expect(rows(carlaPanel)).toContainText("linha 250");
  await expect(rows(own)).toContainText("linha 250");
  await expect(carlaPanel).toContainText(HISTORY);
  await expect(carlaPanel.getByRole("button", { name: TO_END })).toHaveCount(0);
  await expect(own.getByRole("button", { name: TO_END })).toBeVisible();
  await biaPanel.getByRole("button", { name: TO_END }).click();
  await expect(rows(carlaPanel)).toContainText("linha 300");
  await expect(carlaPanel).not.toContainText(HISTORY);

  // O dono fecha o painel; bia, ainda liberada, deixa a tela rolada e perde a permissão ao sair da mesa: a tela volta ao fim.
  await ownerPage.getByRole("button", { name: "Meus agentes" }).click();
  await wheel(biaPage, biaPanel, -10);
  await expect(carlaPanel).toContainText(HISTORY);
  await biaPage.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await walkTo(biaPage, office.map.spawn, ["y", "x"]);
  await expect(carlaPanel).not.toContainText("pode digitar neste agente");
  await expect(rows(carlaPanel)).toContainText("linha 300");
  await expect(carlaPanel).not.toContainText(HISTORY);

  // Num programa que pede o mouse: bia, liberada de novo, clica; carla, não.
  await walkTo(biaPage, deskSpot(office.map, deskId));
  await openOwnAgain(ownerPage);
  await command(ownerPage, own, "mouse");
  await own.getByRole("button", { name: "Permitir uso de IA" }).click();
  await own.getByRole("button", { name: "bia", exact: true }).click();
  await expect(biaPanel).toContainText("Você pode digitar neste agente");
  await expect(rows(carlaPanel)).toContainText("[+] item fechado");
  await clickCell(carlaPage, carlaPanel, GRID, ITEM.col, ITEM.row);
  await carlaPage.waitForTimeout(500);
  await expect(rows(own)).toContainText("[+] item fechado");
  await clickCell(biaPage, biaPanel, GRID, ITEM.col, ITEM.row);
  await expect(rows(carlaPanel)).toContainText("[-] item aberto");
  await wheel(biaPage, biaPanel, 5);
  await expect(rows(carlaPanel)).toContainText("passos: 5");
});

async function openOwnAgain(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Meus agentes" }).click();
  await expect(rows(ownPanel(page))).toContainText("recebi: historico");
}
