import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import type { UpdateStatus } from "@workforces/protocol";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { choosing(): boolean; myDeskId(): string | null; deskScreenPoint(id: string): { x: number; y: number } | null } };

/** O que o processo principal manda à página quando acha uma versão nova, e a cada mudança dela. */
const send = (app: ElectronApplication, version: string, step: UpdateStatus["step"], percent = 100) =>
  app.evaluate(({ BrowserWindow }, status) => BrowserWindow.getAllWindows()[0]!.webContents.send("app:update", status), { version, step, percent } satisfies UpdateStatus);

const banner = (page: Page) => page.locator(".update-banner");
const bottom = async (page: Page, selector: string) => page.locator(selector).evaluate((element) => element.getBoundingClientRect().bottom);

test("a faixa de versão nova aparece em cima de qualquer tela, fecha no X e não cobre o escritório (#102)", async () => {
  const page = await office.login(await office.account("ana"), undefined, undefined, { pickDesk: false });
  const app = office.appFor(page);
  await expect(banner(page)).toHaveCount(0);

  // Dentro do escritório: ocupa o topo e empurra o resto, sem sobra embaixo.
  await send(app, "9.9.9", "ready");
  await expect(banner(page)).toContainText("A versão 9.9.9 está pronta para instalar.");
  const height = await page.evaluate(() => window.innerHeight);
  const faixa = await bottom(page, ".update-banner");
  expect(await page.locator(".office").evaluate((element) => element.getBoundingClientRect().top)).toBeCloseTo(faixa, 0);
  expect(await bottom(page, ".office")).toBeCloseTo(height, 0);
  await page.screenshot({ path: "test-results/faixa-escritorio.png" });

  // O mapa desceu junto: o clique ainda acerta a mesa.
  await expect.poll(() => page.locator("canvas").first().evaluate((canvas) => canvas.getBoundingClientRect().bottom)).toBeLessThanOrEqual(height + 1);
  const point = (await page.evaluate(() => (window as unknown as Hook).__workforces.deskScreenPoint("mesa-3")))!;
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.myDeskId())).toBe("mesa-3");

  // As janelas abrem embaixo da faixa, que continua à mão.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Pausa" })).toBeVisible();
  expect(await page.locator(".modal-backdrop").evaluate((element) => element.getBoundingClientRect().top)).toBeCloseTo(faixa, 0);
  await page.screenshot({ path: "test-results/faixa-pausa.png" });
  await page.keyboard.press("Escape");

  // Fechada, some e devolve o espaço; a mesma versão não volta ao trocar de tela, e outra versão volta.
  await banner(page).getByRole("button", { name: "Fechar" }).click();
  await expect(banner(page)).toHaveCount(0);
  expect(await page.locator(".office").evaluate((element) => element.getBoundingClientRect().top)).toBe(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Sair/ }).first().click();
  await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  await send(app, "9.9.9", "ready");
  await send(app, "9.9.9", "downloadFailed");
  // Uma ida à página depois dos avisos: ela já os recebeu, e a faixa continua fechada.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(banner(page)).toHaveCount(0);
  await send(app, "9.9.10", "ready");
  await expect(banner(page)).toContainText("9.9.10");
  // A tela inicial, que cabe na janela, não ganha rolagem por causa da faixa.
  const leftover = () => page.evaluate(() => (window.innerWidth === 1060 ? document.documentElement.scrollHeight - window.innerHeight : null));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1060, 800));
  await expect.poll(leftover).toBe(0);
  await page.screenshot({ path: "test-results/faixa-inicial.png" });
});

test("a faixa acompanha a versão nova: a linha do download, o Atualizar quando termina, e o que fazer se falhar (#167)", async () => {
  const { app, page } = await office.launchApp();
  await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();
  const action = (name: string) => banner(page).getByRole("button", { name, exact: true });
  const line = banner(page).getByRole("progressbar");
  const height = () => banner(page).evaluate((element) => element.getBoundingClientRect().height);

  // Baixando: a linha enche na medida do download, e ainda não há o que clicar além do X.
  await send(app, "9.9.9", "downloading", 0);
  await expect(banner(page).getByRole("status")).toHaveText("Saiu a versão 9.9.9. Baixando…");
  await send(app, "9.9.9", "downloading", 45);
  await expect(line).toHaveAttribute("aria-valuenow", "45");
  const filled = () => line.evaluate((element) => element.getBoundingClientRect().width / element.parentElement!.getBoundingClientRect().width);
  await expect.poll(filled).toBeCloseTo(0.45, 2);
  // A linha fica dentro do amarelo: colada na borda, ela some no fundo escuro da tela inicial.
  expect(await line.evaluate((element) => element.parentElement!.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom)).toBeCloseTo(2, 1);
  await expect(banner(page).getByRole("button")).toHaveCount(1);
  await expect(action("Fechar")).toBeVisible();
  await page.screenshot({ path: "test-results/faixa-baixando.png" });
  const before = await height();

  // Terminou: a linha some, o botão aparece e a faixa não muda de altura.
  await send(app, "9.9.9", "ready");
  await expect(action("Atualizar")).toBeVisible();
  await expect(line).toHaveCount(0);
  expect(await height()).toBeCloseTo(before, 1);
  await page.screenshot({ path: "test-results/faixa-pronta.png" });

  // O download falhou: a faixa diz e oferece tentar de novo.
  await send(app, "9.9.9", "downloadFailed", 45);
  await expect(banner(page).getByRole("alert")).toHaveText("Não consegui baixar a versão 9.9.9. Confira a internet e tente de novo.");
  await expect(action("Tentar de novo")).toBeVisible();

  // Reiniciando: nada a clicar. Se o app não fecha, a faixa diz o que fazer.
  await send(app, "9.9.9", "restarting");
  await expect(banner(page).getByRole("status")).toHaveText("Instalando a versão 9.9.9… O app reabre sozinho.");
  await expect(banner(page).getByRole("button")).toHaveCount(0);
  await send(app, "9.9.9", "restartFailed");
  await expect(banner(page).getByRole("alert")).toHaveText("Não consegui reiniciar para atualizar. Feche o WorkForces pela bandeja e abra de novo.");
  await action("Fechar").click();
  await expect(banner(page)).toHaveCount(0);
});

test("mexer nos menus pede ao app para procurar versão nova (#167)", async () => {
  const page = await office.login(await office.account("bia"));
  const app = office.appFor(page);
  type Counter = { __checks: number };
  await app.evaluate(({ ipcMain }) => {
    (globalThis as unknown as Counter).__checks = 0;
    ipcMain.on("app:updateCheck", () => (globalThis as unknown as Counter).__checks++);
  });
  let seen = 0;
  /** Quantos pedidos vieram não importa (quem segura o excesso é o app): cada passo traz ao menos um. */
  const asked = async (step: string) => {
    const count = () => app.evaluate(() => (globalThis as unknown as Counter).__checks);
    await expect.poll(count, { message: step }).toBeGreaterThan(seen);
    seen = await count();
  };

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Pausa" })).toBeVisible();
  await asked("abrir a Pausa");
  await page.getByRole("button", { name: "Sair do escritório", exact: true }).click();
  await asked("voltar à tela inicial");
  await page.getByRole("button", { name: "Escritórios", exact: true }).click();
  await asked("abrir Escritórios");
  await page.getByRole("button", { name: "Voltar", exact: true }).click();
  await asked("voltar dos Escritórios");
  await page.getByRole("button", { name: /^Continuar/ }).click();
  await page.waitForFunction(() => "__workforces" in window);
  await asked("entrar no escritório");
});

test("na primeira vez, a faixa aparece também no Personalizar e continua no topo ao rolar (#102)", async () => {
  const { app, page } = await office.launchApp({ profile: null, size: { width: 800, height: 560 } });
  await expect(page.locator(".customize-first")).toBeVisible();
  await send(app, "9.9.9", "ready");
  await expect(banner(page)).toBeVisible();
  await page.mouse.move(400, 400);
  await page.evaluate(() => window.scrollTo(0, 300));
  expect(await banner(page).evaluate((element) => element.getBoundingClientRect().top)).toBe(0);
  await page.screenshot({ path: "test-results/faixa-personalizar.png" });
});
