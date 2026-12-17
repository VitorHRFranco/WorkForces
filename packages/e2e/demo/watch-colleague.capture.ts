import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { deskSeat, deskSpot, startOffice, walkTo, type AgentTerminal, type Office } from "../test/support/office.js";
import { SCENE_SIZE, demoAi, english, recordScene, toSecondMonitor, toyProject } from "./scene.js";
import { agentReady, idle } from "./agent.js";

const DEMO_AGENT = fileURLToPath(new URL("./demo-agent.mjs", import.meta.url));
/** O pedido da bia ao Claude Code: mostra o token (que o escritório mascara) e acha o bug de frete do projeto de brinquedo. */
const ASK = "print config.env, then tell me in one line the shipping bug in cart.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

test("cena: ver o agente de uma colega trabalhando, com o token mascarado", async () => {
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  const anaPage = await office.login(ana, SCENE_SIZE);
  await toSecondMonitor(office.appFor(anaPage));
  await expect.poll(() => anaPage.evaluate(() => [innerWidth, innerHeight])).toEqual([SCENE_SIZE.width, SCENE_SIZE.height]);
  // A bia não abre o app, só a conexão: um app a menos desenhando o jogo deixa a gravação fluida.
  const biaOnline = await office.connect(bia);
  biaOnline.move(deskSeat(office.map, "mesa-2"));
  const real = demoAi() === "claude";
  // Terminal estreito, para a letra caber maior no painel.
  const size = { project: "loja", cols: 64, rows: 20 };
  const agent: AgentTerminal = real
    ? await office.startAgent(bia, undefined, { ...size, real: true, cwd: toyProject() })
    : await office.startAgent(bia, DEMO_AGENT, size);
  if (real) await agentReady(agent);
  await english(anaPage);
  await anaPage.waitForTimeout(2_500); // o robô da bia aparece

  const rec = await recordScene(anaPage, "watch-colleague");
  await anaPage.waitForTimeout(300);
  rec.mark("walk");
  await walkTo(anaPage, deskSpot(office.map, "mesa-2"));
  rec.mark(null);
  const screen = anaPage.getByRole("region", { name: "Desk terminal" }).locator(".xterm-rows");
  await expect(screen).toBeVisible();
  await anaPage.waitForTimeout(800);
  if (real) {
    agent.write(ASK);
    await anaPage.waitForTimeout(900);
    agent.write("\r");
    rec.mark("wait");
    await expect(screen).toContainText("••••", { timeout: 120_000 });
    await idle(agent);
    rec.mark(null);
  } else {
    await expect(screen).toContainText("••••", { timeout: 30_000 });
  }
  await anaPage.waitForTimeout(2_000);
  // Enter abre o chat (o painel cobre parte da caixa: clicar nela não daria).
  await anaPage.keyboard.press("Enter");
  await anaPage.keyboard.type("nice catch, bia!", { delay: 25 });
  await anaPage.keyboard.press("Enter");
  await anaPage.waitForTimeout(500);
  biaOnline.chat("thanks! fixing it now");
  await anaPage.waitForTimeout(1_200);
  expect(await rec.stop()).toBeGreaterThan(0);
});
