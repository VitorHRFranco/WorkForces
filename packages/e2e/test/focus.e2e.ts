import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { deskSpot, enterMeetingRoom, openTv, pickStatus, startOffice, stays, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeEach(async () => {
  office = await startOffice();
});
test.afterEach(async () => {
  await office?.stop();
});

type Hooks = {
  __wfVoice: { received(): number; clear(): void };
  __workforces: { robotAlerts(): string[]; myDeskId(): string | null; deskAreas(): { deskId: string; closed: boolean }[]; focusTagOf(name: string): { text: string; on: "desk" | "name" } | null };
};
const notifications = (app: ElectronApplication) =>
  app.evaluate(() => ((globalThis as unknown as { __wfNotifications?: { title: string }[] }).__wfNotifications ?? []).map((n) => n.title));
const tagOf = (page: Page, name: string) => page.evaluate((who) => (window as unknown as Hooks).__workforces.focusTagOf(who), name);
const areas = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__workforces.deskAreas());
const myDesk = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__workforces.myDeskId()!);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const notice = (page: Page) => page.locator(".wf-aviso");
/** Quantos pacotes de voz chegam em um segundo e meio. */
const voicePackets = async (page: Page) => {
  await page.waitForTimeout(500); // o que já estava a caminho
  await page.evaluate(() => (window as unknown as Hooks).__wfVoice.clear());
  await page.waitForTimeout(1_500);
  return page.evaluate(() => (window as unknown as Hooks).__wfVoice.received());
};
/** O relógio da página pula para a frente, como num computador que dormiu. */
const skipTime = (page: Page, minutes: number) =>
  page.evaluate((ms) => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + ms;
  }, minutes * 60_000);

test("em foco: os colegas não interrompem, os agentes avisam, e no fim tudo volta (#177)", async () => {
  test.setTimeout(180_000);
  const biaAccount = await office.account("bia");
  const ana = await office.login(await office.account("ana"));
  const bia = await office.login(biaAccount, { width: 1360, height: 800 }, { WF_E2E_NOTIFICATIONS: "1" });
  const biaApp = office.appFor(bia);
  const biaDesk = await myDesk(bia);
  const spot = deskSpot(office.map, biaDesk);
  await walkTo(bia, spot);
  // Dentro da mesa de bia: dali se vê a área e se ouve, e quem já está dentro fica quando ela fecha.
  await walkTo(ana, spot);
  await office.startAgent(biaAccount);
  await expect.poll(() => areas(ana)).toContainEqual({ deskId: biaDesk, closed: false });

  // Com o terminal aberto, que é de onde se escolhe o foco: a barrinha da voz não cobre o botão do status.
  await button(bia, "Meus agentes").click();
  const panel = bia.getByRole("region", { name: "Meus agentes" });
  await expect(panel.locator(".xterm")).toBeVisible();
  await pickStatus(bia, "Em foco por 25 min");
  const bar = bia.getByRole("group", { name: "Em foco" });
  await expect(bar).toContainText("faltam 25 min");
  await bia.screenshot({ path: "test-results/foco.png" });
  await panel.getByRole("button", { name: "Fechar" }).click();

  // O que ana vê: a mesa fechada, a plaquinha no lugar de "fechada" e nenhum botão de cutucar.
  await expect.poll(() => areas(ana)).toContainEqual({ deskId: biaDesk, closed: true });
  await expect.poll(() => tagOf(ana, "bia")).toEqual({ text: expect.stringMatching(/^em foco até \d{1,2}h\d\d$/), on: "desk" });
  await ana.locator(".office-online").click();
  const line = ana.getByRole("dialog", { name: "Quem está aqui" }).locator(".person-line", { hasText: "bia" });
  await expect(line).toContainText(/Em foco até \d{1,2}h\d\d/);
  await expect(line.getByRole("button", { name: "Cutucar bia" })).toHaveCount(0);
  await ana.screenshot({ path: "test-results/foco-colega.png" });

  // Ana fala do lado dela e a menciona: nada chega nem aparece.
  await expect(button(bia, "Microfone mutado até o foco acabar")).toBeDisabled();
  await ana.locator(".office-online").click();
  await ana.keyboard.down("v");
  expect(await voicePackets(bia)).toBe(0);
  await ana.keyboard.up("v");
  await ana.keyboard.press("Enter");
  const message = ana.getByRole("combobox", { name: "Mensagem" });
  await message.fill("@bia oi");
  await message.press("Enter");
  await message.press("Escape");
  await stays(() => notice(bia).count(), 0);

  // Bia anda e trabalha: o agente dela termina e avisa.
  await walkTo(bia, { x: spot.x, y: spot.y + 105 }, ["y"]);
  await expect.poll(() => tagOf(ana, "bia")).toMatchObject({ on: "name" });
  await walkTo(bia, spot, ["y"]);
  await expect.poll(() => tagOf(ana, "bia")).toMatchObject({ on: "desk" });
  await button(bia, "Meus agentes").click();
  await panel.locator(".xterm").click();
  await bia.keyboard.type("avisar");
  await bia.keyboard.press("Enter");
  await expect(panel).toContainText("recebi: avisar");
  await panel.getByRole("button", { name: "Fechar" }).click();
  await expect.poll(() => notifications(biaApp), { timeout: 15_000 }).toEqual(["projeto-bia terminou"]);
  await expect.poll(() => bia.evaluate(() => (window as unknown as Hooks).__workforces.robotAlerts())).toHaveLength(1);

  // O tempo acaba com a janela escondida: uma notificação, e o resumo espera bia voltar.
  await office.setWindowShown(bia, false);
  await skipTime(bia, 26);
  await expect.poll(() => notifications(biaApp)).toEqual(["projeto-bia terminou", "Seu tempo de foco acabou"]);
  await expect(notice(bia)).toHaveCount(0);
  await office.setWindowShown(bia, true);
  // Nem toda máquina dá o foco à janela que o teste mostra.
  await biaApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.emit("focus"));
  await expect(notice(bia)).toHaveText("Seu tempo de foco acabou. Enquanto isso: 1 menção");
  await expect(bar).toHaveCount(0);
  await expect.poll(() => tagOf(ana, "bia")).toBeNull();
  await expect.poll(() => areas(ana)).toContainEqual({ deskId: biaDesk, closed: false });
  await ana.keyboard.down("v");
  expect(await voicePackets(bia)).toBeGreaterThan(10);
  await ana.keyboard.up("v");
  await ana.locator(".office-online").click();
  await expect(line.getByRole("button", { name: "Cutucar bia" })).toBeVisible();
  expect(await notifications(biaApp)).toHaveLength(2);
});

test("a mesa depois do foco: a escolha feita à mão vale, e o app fechado em foco a devolve na volta (#177)", async () => {
  test.setTimeout(180_000);
  const ana = await office.login(await office.account("ana"));
  const bia = await office.login(await office.account("bia"), undefined, { WF_E2E_NOTIFICATIONS: "1" });
  const biaDesk = await myDesk(bia);
  await walkTo(ana, deskSpot(office.map, biaDesk));
  const closed = async () => (await areas(ana)).find(({ deskId }) => deskId === biaDesk)?.closed;
  await expect.poll(closed).toBe(false);

  // Abriu e fechou à mão durante o foco: no fim, fica fechada. O resumo de quem encerra antes.
  await pickStatus(bia, "Em foco sem limite");
  await expect(bia.getByRole("group", { name: "Em foco" })).toContainText("sem limite");
  await expect.poll(closed).toBe(true);
  // Bia estava na entrada: o personagem vai sozinho para a mesa.
  await expect.poll(() => tagOf(ana, "bia")).toEqual({ text: "em foco", on: "desk" });
  await expect.poll(() => tagOf(bia, "bia")).toEqual({ text: "em foco", on: "desk" });
  await bia.waitForTimeout(1_000);
  await bia.screenshot({ path: "test-results/foco-na-mesa.png" });
  await button(bia, "Escritório").click();
  await button(bia, "Mesa: fechada").click();
  await expect.poll(closed).toBe(false);
  await button(bia, "Mesa: aberta").click();
  await expect.poll(closed).toBe(true);
  await button(bia, "Escritório").click();
  await ana.keyboard.press("Enter");
  const message = ana.getByRole("combobox", { name: "Mensagem" });
  await message.fill("@bia oi");
  await message.press("Enter");
  await expect(message).toHaveValue("");
  await bia.waitForTimeout(500);
  await button(bia, "Encerrar").click();
  await expect(notice(bia)).toHaveText("Enquanto você estava em foco: 1 menção");
  await expect.poll(() => tagOf(ana, "bia")).toBeNull();
  await stays(closed, true);
  await button(bia, "Escritório").click();
  await button(bia, "Mesa: fechada").click();
  await expect.poll(closed).toBe(false);
  await button(bia, "Escritório").click();

  // Fecha o app em foco: a mesa continua fechada, e abre quando bia volta, já Disponível.
  await pickStatus(bia, "Em foco por 50 min");
  await expect.poll(closed).toBe(true);
  const dataDir = office.dataDirFor(bia);
  await office.closeApp(office.appFor(bia));
  await expect(ana.locator(".office-online")).toContainText("1 pessoa online");
  expect(await closed()).toBe(true);
  const again = await office.launchApp({ dataDir, name: "bia" });
  await expect(again.page.getByRole("button", { name: "Escritório", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect.poll(closed).toBe(false);
  expect(await tagOf(ana, "bia")).toBeNull();
});

test("pelo teclado, e o convite de reunião que espera o fim do foco (#177)", async () => {
  const ana = await office.login(await office.account("ana"));
  const bia = await office.login(await office.account("bia"), undefined, { WF_E2E_NOTIFICATIONS: "1" });
  const menu = button(bia, "Escritório");
  const card = bia.getByRole("group", { name: "Seu status" });

  // O Enter no status abre o cartão com o foco nele; o Esc fecha só o cartão.
  await menu.focus();
  await bia.keyboard.press("Enter");
  await button(bia, "Disponível").focus();
  await bia.keyboard.press("Enter");
  await expect(card.getByRole("button", { name: "Disponível" })).toBeFocused();
  await bia.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(button(bia, "Disponível")).toBeFocused();
  await bia.keyboard.press("Enter");
  await bia.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Em foco por 25 min" })).toBeFocused();
  await bia.keyboard.press("ArrowDown");
  await bia.keyboard.press("Enter");
  await expect(bia.getByRole("group", { name: "Em foco" }).filter({ hasText: "Encerrar" })).toContainText("faltam 50 min");
  await expect(card).toHaveCount(0);
  await expect(menu).toBeFocused();

  await enterMeetingRoom(ana);
  await openTv(ana);
  await button(ana, "Iniciar reunião").click();
  await button(ana, "Convidar").click();
  await button(ana, "Convidar bia para a reunião").click();
  await expect(notice(ana)).toHaveText(/^bia está em foco até \d{1,2}h\d\d e vai ver o convite depois\.$/);
  const invite = button(bia, "Ir para a sala");
  await stays(() => invite.count(), 0);
  expect(await notifications(office.appFor(bia))).toEqual([]);
  await button(bia, "Encerrar").click();
  await expect(invite).toBeVisible();
});
