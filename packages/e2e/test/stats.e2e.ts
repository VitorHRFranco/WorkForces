import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { isStatsPiece, mergeStats, type OfficeStatsSent, type Point, type StatTotals } from "@workforces/protocol";
import { startOffice, type Office } from "./support/office.js";

const SIZE = { width: 1240, height: 800 };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Uma parede livre na planta Clássica: um ponto no meio do painel posto ali. */
const ELSEWHERE = { x: 200, y: 54 };

type Hook = { __workforces: { mapScreenPoint(x: number, y: number): Point; view(): { zoom: number } } };
const card = (page: Page) => page.getByRole("group", { name: "Números do escritório" });
const row = (page: Page, name: string) => card(page).locator(".numeros-linha", { hasText: name }).locator("dd");
const tab = (page: Page, name: string) => card(page).getByRole("button", { name, exact: true });

async function zoomOut(page: Page): Promise<void> {
  await page.mouse.move(SIZE.width / 2, SIZE.height / 2);
  await page.mouse.wheel(0, 3000);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.view().zoom)).toBe(1);
}
/** O meio do painel de números na tela. */
async function panelAt(office: Office, page: Page): Promise<Point> {
  const { x, y } = office.map.props.find(({ sprite }) => isStatsPiece(sprite))!;
  return page.evaluate((at) => (window as unknown as Hook).__workforces.mapScreenPoint(at.x, at.y - 20), { x, y });
}
async function clickAt(page: Page, at: Point): Promise<void> {
  await page.mouse.move(at.x, at.y, { steps: 3 });
  await page.mouse.click(at.x, at.y);
}
const clickPanel = async (office: Office, page: Page) => clickAt(page, await panelAt(office, page));
const clickMap = async (page: Page, { x, y }: Point) => clickAt(page, await page.evaluate((at) => (window as unknown as Hook).__workforces.mapScreenPoint(at.x, at.y), { x, y }));
/** O que o servidor mandou por último, já somado. */
async function sent(office: Office, page: Page): Promise<StatTotals> {
  const last = (await office.messagesFor(page)).filter((text) => text.startsWith('{"type":"stats"')).at(-1);
  if (!last) return {};
  const { hours, older } = JSON.parse(last) as OfficeStatsSent;
  return hours.reduce((sum, { values }) => mergeStats(sum, values), older);
}

test("o painel da parede mostra os números do escritório, que mudam sozinhos com o cartão aberto (#176)", async () => {
  test.setTimeout(240_000);
  const office = await startOffice({ admins: ["ana"] });
  try {
    const anaAccount = await office.account("ana");
    const ana = await office.login(anaAccount, SIZE);
    const bia = await office.login(await office.account("bia"), SIZE);
    await zoomOut(ana);

    // De longe, sem andar até ele: a dica, a mão e o cartão na hora.
    const at = await panelAt(office, ana);
    await ana.mouse.move(at.x, at.y, { steps: 3 });
    await expect.poll(() => ana.locator("canvas").first().evaluate((canvas) => canvas.style.cursor)).toBe("pointer");
    await ana.screenshot({ path: "test-results/numeros-dica.png" });
    await ana.mouse.click(at.x, at.y);
    await expect(card(ana)).toBeVisible();
    await expect(row(ana, "Agentes trabalharam")).toHaveText("0 min");
    await expect(row(ana, "Pessoas conversaram")).toHaveText("0 min");
    await expect(row(ana, "Mais gente junta")).toHaveText("2 pessoas");

    // Com o cartão aberto: o agente trabalha, as duas conversam, escrevem e reagem.
    const agent = await office.startAgent(anaAccount);
    agent.write("oi\r");
    await bia.keyboard.down("v");
    await bia.waitForTimeout(2_500);
    await bia.keyboard.up("v");
    await bia.keyboard.press("Enter");
    await bia.getByRole("button", { name: "Café" }).click();
    await bia.keyboard.type("bom dia");
    await bia.keyboard.press("Enter");
    await expect(row(ana, "Mensagens no chat")).toHaveText("1", { timeout: 40_000 });
    await expect(row(ana, "Agentes trabalharam")).toHaveText("menos de 1 min");
    await expect(row(ana, "Pessoas conversaram")).toHaveText("menos de 1 min");
    await expect(card(ana).getByRole("listitem").filter({ has: ana.getByAltText("Café") })).toHaveText("1");
    const totals = await sent(office, ana);
    expect(totals.agentMs).toBeGreaterThan(1_000);
    expect(totals.talkMs).toBeGreaterThan(1_500);
    expect(totals).toMatchObject({ people: 2, messages: 1, "react:coffee": 1, agentsAtOnce: 1 });

    // O Esc fecha só o cartão; o clique no painel o abre e o fecha.
    await ana.keyboard.press("Escape");
    await expect(card(ana)).toHaveCount(0);
    await expect(ana.getByRole("dialog")).toHaveCount(0);
    await clickPanel(office, ana);
    await expect(card(ana)).toBeVisible();
    await clickPanel(office, ana);
    await expect(card(ana)).toHaveCount(0);

    // Decorando, o clique é das peças. O painel posto noutra parede abre os números dali.
    const button = (name: string) => ana.getByRole("button", { name, exact: true });
    await button("Escritório").click();
    await button("Decorar").click();
    await clickPanel(office, ana);
    await expect(card(ana)).toHaveCount(0);
    await ana.keyboard.press("Escape");
    await ana.locator(".decor-abas").getByRole("button", { name: "Parede" }).click();
    await ana.locator(".decor-pecas").getByRole("button", { name: "Painel de números", exact: true }).click();
    await clickMap(ana, ELSEWHERE);
    await button("Salvar").click();
    await expect(button("Salvar")).toHaveCount(0);
    await clickMap(ana, ELSEWHERE);
    await expect(card(ana)).toBeVisible();
    await ana.screenshot({ path: "test-results/numeros-noutra-parede.png" });

    // Ocupado, o painel não responde.
    await button("Escritório").click();
    await button("Disponível").click();
    await expect(button("Voltar para Disponível")).toBeVisible();
    await clickMap(ana, ELSEWHERE);
    await expect(card(ana)).toHaveCount(0);
  } finally {
    await office.stop();
  }
});

test("os números de antes continuam lá: 7 dias com uma barra por dia, e Tudo desde o começo (#176)", async () => {
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  const day = (ago: number) => new Date(noon).setDate(noon.getDate() - ago);
  const past = [9, 2, 0.5, 11, 16, 12].map((hours, index) => ({ at: day(6 - index), kind: "agentMs" as const, value: hours * HOUR }));
  const office = await startOffice({
    mapFile: fileURLToPath(new URL("../../../assets/map/classic-corporate.tmj", import.meta.url)),
    past: [
      ...past,
      { at: day(1), kind: "agentsAtOnce", value: 8 },
      { at: day(1), kind: "talkMs", value: 9 * HOUR + 10 * MINUTE },
      { at: day(1), kind: "meetingMs", value: 4 * HOUR + 25 * MINUTE },
      { at: day(1), kind: "meetings", value: 11 },
      { at: day(1), kind: "messages", value: 742 },
      { at: day(1), kind: "people", value: 7 },
      { at: day(1), kind: "react:heart", value: 40 },
      { at: 0, kind: "since", value: day(40) },
      { at: 0, kind: "agentMs", value: 1_200 * HOUR },
      { at: 0, kind: "messages", value: 12_000 },
      { at: 0, kind: "people", value: 9 },
    ],
  });
  try {
    const ana = await office.login(await office.account("ana"), SIZE);
    await zoomOut(ana);
    await clickPanel(office, ana);
    await expect(row(ana, "Agentes trabalharam")).toHaveText("0 min");
    await expect(row(ana, "Mais gente junta")).toHaveText("1 pessoa");

    await tab(ana, "7 dias").click();
    await expect(row(ana, "Agentes trabalharam")).toHaveText("50 h 30 min");
    await expect(card(ana)).toContainText("até 8 ao mesmo tempo");
    await expect(row(ana, "Pessoas conversaram")).toHaveText("9 h 10 min");
    await expect(row(ana, "Em reunião")).toHaveText("4 h 25 min");
    await expect(card(ana)).toContainText("11 reuniões");
    await expect(row(ana, "Mensagens no chat")).toHaveText("742");
    const bars = card(ana).locator(".numeros-semana li");
    await expect(bars).toHaveCount(7);
    await expect(bars.last()).toHaveAccessibleName("hoje: 0 min");
    await bars.nth(4).hover();
    await expect(card(ana).locator(".numeros-semana b")).toHaveText("16 h");
    await ana.screenshot({ path: "test-results/numeros-semana.png" });

    await tab(ana, "Tudo").click();
    await expect(row(ana, "Agentes trabalharam")).toHaveText("1250 h 30 min");
    await expect(row(ana, "Mensagens no chat")).toHaveText("12.742");
    await expect(row(ana, "Mais gente junta")).toHaveText("9 pessoas");
    await expect(card(ana)).toContainText("Contando desde");
    await ana.screenshot({ path: "test-results/numeros-tudo.png" });

    // Numa janela baixa, o cartão rola por dentro e não sai da tela.
    await tab(ana, "7 dias").click();
    await ana.setViewportSize({ width: 800, height: 420 });
    await expect.poll(async () => {
      const box = (await card(ana).boundingBox())!;
      return box.y >= 0 && box.y + box.height <= 420 && box.x >= 0 && box.x + box.width <= 800;
    }).toBe(true);
    await ana.screenshot({ path: "test-results/numeros-baixa.png" });
  } finally {
    await office.stop();
  }
});
