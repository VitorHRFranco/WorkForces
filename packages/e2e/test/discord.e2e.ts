import { hostname, userInfo } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { FakeDiscord } from "./support/fake-discord.js";
import { pickFirstFreeDesk, startOffice, type Office } from "./support/office.js";

let office: Office;
const discord = new FakeDiscord();
test.beforeAll(async () => {
  office = await startOffice();
  await discord.open();
});
test.afterAll(async () => {
  await office?.stop();
  await discord.dispose();
});

const settings = async (page: Page) => {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Configurações" }).click();
  return page.getByRole("checkbox", { name: /Mostrar no Discord/ });
};
const closeSettings = async (page: Page) => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
const question = (page: Page) => page.locator(".discord-pergunta");
const answer = (page: Page, name: "Sim" | "Não") => question(page).getByRole("button", { name, exact: true }).click();
const reenter = async (page: Page) => {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sair do escritório", exact: true }).click();
  await page.getByRole("button", { name: /^Continuar/ }).click();
  await page.waitForFunction(() => "__workforces" in window);
};
const nothingSent = () => expect({ hellos: discord.hellos, received: discord.received }).toEqual({ hellos: 0, received: "" });

test("com o Discord aberto, o app pergunta uma vez só; sem resposta, vale o não (#161)", async () => {
  test.setTimeout(120_000);
  // Na escolha da mesa, a pergunta espera: os 10 s não passam atrás de outra coisa.
  const ana = await office.account("ana");
  const page = await office.login(ana, undefined, discord.env, { pickDesk: false });
  await page.waitForTimeout(1_000);
  await expect(question(page)).toHaveCount(0);
  await pickFirstFreeDesk(page);
  await expect(question(page)).toContainText("Mostrar atividade no Discord?");
  const shownAt = Date.now();

  // A barra se esvai, e em uns 10 s o aviso some sozinho.
  const left = () => question(page).locator(".discord-tempo").evaluate((bar) => new DOMMatrix(getComputedStyle(bar).transform).a);
  const first = await left();
  await expect.poll(left).toBeLessThan(first - 0.1);
  await expect(question(page)).toHaveCount(0, { timeout: 15_000 });
  expect(Date.now() - shownAt).toBeGreaterThan(8_000);

  // Ficou desligado, e nada foi dito ao Discord.
  await expect(await settings(page)).not.toBeChecked();
  await closeSettings(page);
  nothingSent();

  // Não pergunta de novo.
  await reenter(page);
  await page.waitForTimeout(1_500);
  await expect(question(page)).toHaveCount(0);
  nothingSent();
});

test("o Não fecha na hora, e quem já mexeu na opção não vê a pergunta (#161)", async () => {
  const page = await office.login(await office.account("bia"), undefined, discord.env);
  await answer(page, "Não");
  await expect(question(page)).toHaveCount(0);
  await expect(await settings(page)).not.toBeChecked();
  nothingSent();

  // Sem Discord aberto não há pergunta; quem liga e desliga a opção já escolheu.
  await discord.close();
  const other = await office.login(await office.account("caio"), undefined, discord.env);
  const show = await settings(other);
  await expect(show).toBeEnabled();
  await show.click();
  await show.click();
  await expect(show).not.toBeChecked();
  await closeSettings(other);
  await discord.open();
  await reenter(other);
  await other.waitForTimeout(1_500);
  await expect(question(other)).toHaveCount(0);
});

test("com o Sim, o perfil acompanha o escritório e os agentes, sem nome nenhum, e dá para desligar (#161)", async () => {
  test.setTimeout(120_000);
  // Na tela inicial, o app nem procura o Discord.
  const duda = await office.account("duda");
  const { app: idle, page: launcher } = await office.launchApp({ name: "duda", env: discord.env });
  await launcher.getByRole("button", { name: "Entrar num escritório" }).waitFor();
  await launcher.waitForTimeout(1_000);
  expect(discord.connected).toBe(0);
  nothingSent();
  await office.closeApp(idle);

  const before = Math.floor(Date.now() / 1000);
  const page = await office.login(duda, undefined, discord.env);
  await answer(page, "Sim");
  await expect(question(page)).toHaveCount(0);
  await expect.poll(() => discord.activity?.details).toBe("No escritório");
  expect(discord.activity).toEqual({
    details: "No escritório",
    timestamps: { start: expect.any(Number) },
    assets: { large_image: "logo", large_text: "WorkForces" },
    buttons: [{ label: "Conhecer o WorkForces", url: "https://vitorhrfranco.github.io/WorkForces/pt/" }],
  });
  const since = discord.activity!.timestamps!.start;
  expect(since).toBeGreaterThanOrEqual(before);
  expect(since).toBeLessThanOrEqual(Math.ceil(Date.now() / 1000));

  // Um agente começa a trabalhar, e para. O app o acha pelo registro quando a página pergunta: abrir "Meus agentes" faz isso.
  await office.startAgent(duda);
  await page.getByRole("button", { name: "Meus agentes" }).click();
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await expect(panel).toContainText("agente de brinquedo");
  await panel.locator(".xterm").click();
  await page.keyboard.type("oi");
  await page.keyboard.press("Enter");
  await expect.poll(() => discord.activity?.state, { intervals: [50] }).toBe("1 agente trabalhando");
  await expect.poll(() => discord.activity?.state, { timeout: 15_000 }).toBeUndefined();
  expect(discord.activity?.details).toBe("No escritório");
  await page.getByRole("button", { name: "Meus agentes" }).click();

  // O Discord fecha e abre de novo: o perfil volta sozinho, com o mesmo tempo.
  await discord.close();
  await discord.open();
  await expect.poll(() => discord.activity?.timestamps?.start).toBe(since);

  // Sair do escritório limpa; voltar mostra de novo.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sair do escritório", exact: true }).click();
  await expect.poll(() => discord.activity).toBeNull();
  await expect.poll(() => discord.connected).toBe(0);
  await page.getByRole("button", { name: /^Continuar/ }).click();
  await expect.poll(() => discord.activity?.details, { timeout: 15_000 }).toBe("No escritório");

  // Desligar limpa na hora e fica desligado; ligar mostra de novo.
  await page.waitForFunction(() => "__workforces" in window);
  let show = await settings(page);
  await expect(show).toBeChecked();
  await show.click();
  await expect.poll(() => discord.activity).toBeNull();
  await expect.poll(() => discord.connected).toBe(0);
  await closeSettings(page);
  show = await settings(page);
  await expect(show).not.toBeChecked();
  await show.click();
  await expect.poll(() => discord.activity?.details).toBe("No escritório");

  // Nada do que saiu diz quem é, onde está ou no que trabalha.
  const sent = discord.received.toLowerCase();
  expect(sent).not.toMatch(/\bduda\b/);
  for (const secret of ["projeto-", new URL(office.url).host, "127.0.0.1", "localhost", hostname(), userInfo().username]) expect(sent).not.toContain(secret.toLowerCase());

  // Fechar o app limpa.
  await office.closeApp(office.appFor(page));
  await expect.poll(() => discord.connected).toBe(0);
});
