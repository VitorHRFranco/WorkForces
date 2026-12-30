import { expect, test, type Page } from "@playwright/test";
import { deskSpot, startOffice, walkTo, type Office } from "./support/office.js";
import { command as run, openOwn, wheel } from "./support/terminal-mouse.js";
import { measureFrames, measureTyping, watchTyping, type Latency } from "./support/typing.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

const KEYS = 60;
/** Folgado para a máquina do CI; antes da #94, o dono esperava uns 110 ms e o colega, de 134 a 148. */
const MAX_MEDIAN_MS = 120;
/** O maior intervalo entre dois quadros com a tela mudando sem parar: acima disto, ela parece travada. */
const MAX_GAP_MS = 250;
const report = (what: string, result: object) => console.log(`[#94] ${process.platform} | ${what} | ${JSON.stringify(result)}`);

/** Põe o agente de brinquedo a medir e espera a tela dele chegar. */
async function start(page: Page, command: "medir" | "medir mexendo") {
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await panel.locator(".xterm").click();
  await page.keyboard.type(command);
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("medindo");
}

/** Depois da digitação, na mesma tela: cada toque da roda, até o que o programa desenhou por causa dele aparecer (#170). */
async function measureWheel(page: Page, source: "own" | "desk"): Promise<Latency> {
  const panel = page.getByRole("region", { name: source === "own" ? "Meus agentes" : "Terminal da mesa" });
  await page.keyboard.press("r");
  await expect(panel).toContainText("pronto para rolar");
  await watchTyping(page, source, "rolagem");
  return measureTyping(page, KEYS, () => wheel(page, panel, 1));
}

for (const command of ["medir", "medir mexendo"] as const) {
  test(`o dono digita e a letra aparece (${command})`, async () => {
    const owner = await office.account(command === "medir" ? "dora" : "davi");
    const page = await office.login(owner);
    await office.startAgent(owner);
    await page.getByRole("button", { name: "Meus agentes" }).click();
    await start(page, command);
    await watchTyping(page, "own");
    const typing = await measureTyping(page, KEYS);
    report(`dono, ${command}`, typing);
    expect(typing.median).toBeLessThanOrEqual(MAX_MEDIAN_MS);
    if (command === "medir mexendo") {
      const frames = await measureFrames(page, 3_000);
      report("quadros do dono", frames);
      expect(frames.worst).toBeLessThanOrEqual(MAX_GAP_MS);
    }
    const scrolling = await measureWheel(page, "own");
    report(`dono rolando, ${command}`, scrolling);
    expect(scrolling.median).toBeLessThanOrEqual(MAX_MEDIAN_MS);
  });
}

test("o dono rola o histórico e a tela acompanha (#170)", async () => {
  const elis = await office.account("elis");
  const page = await office.login(elis);
  await office.startAgent(elis);
  const panel = await openOwn(page);
  await run(page, panel, "historico");
  await expect(panel).toContainText("recebi: historico");
  await watchTyping(page, "own", "historico");
  const scrolling = await measureTyping(page, KEYS, () => wheel(page, panel, -1));
  report("dono rolando o histórico", scrolling);
  expect(scrolling.median).toBeLessThanOrEqual(MAX_MEDIAN_MS);
});

test("o colega liberado digita, e quem só assiste acompanha", async () => {
  test.setTimeout(150_000);
  const [ana, bia, carla] = [await office.account("ana"), await office.account("bia"), await office.account("carla")];
  const anaPage = await office.login(ana);
  const deskId = await anaPage.evaluate(() => (window as unknown as { __workforces: { myDeskId(): string } }).__workforces.myDeskId());
  const biaPage = await office.login(bia);
  const carlaPage = await office.login(carla);
  await office.startAgent(ana);
  await anaPage.getByRole("button", { name: "Meus agentes" }).click();
  await start(anaPage, "medir mexendo");
  await walkTo(biaPage, deskSpot(office.map, deskId));
  await walkTo(carlaPage, deskSpot(office.map, deskId));
  await expect(carlaPage.getByRole("region", { name: "Terminal da mesa" })).toContainText("medindo");
  await watchTyping(carlaPage, "desk");
  const watching = await measureFrames(carlaPage, 3_000);
  report("quadros de quem só assiste", watching);
  expect(watching.worst).toBeLessThanOrEqual(MAX_GAP_MS);
  // Antes da #94 eram 9 no Windows e 7 no Linux.
  expect(watching.perSecond).toBeGreaterThan(10);

  const own = anaPage.getByRole("region", { name: "Meus agentes" });
  await own.getByRole("button", { name: "Permitir uso de IA" }).click();
  await own.getByRole("button", { name: "bia", exact: true }).click();
  const biaPanel = biaPage.getByRole("region", { name: "Terminal da mesa" });
  await expect(biaPanel).toContainText("Você pode digitar neste agente");
  await biaPanel.locator(".xterm").click();
  await watchTyping(biaPage, "desk");
  const typing = await measureTyping(biaPage, KEYS);
  report("colega liberado, medir mexendo", typing);
  report("quadros com alguém liberado", await measureFrames(carlaPage, 3_000));
  expect(typing.median).toBeLessThanOrEqual(MAX_MEDIAN_MS);
  const scrolling = await measureWheel(biaPage, "desk");
  report("colega liberado rolando, medir mexendo", scrolling);
  expect(scrolling.median).toBeLessThanOrEqual(MAX_MEDIAN_MS);
});
