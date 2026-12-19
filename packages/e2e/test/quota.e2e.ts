import { expect, test, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { robotScreenPoint(owner: string): { x: number; y: number } | null; hoverTip(): string | null } };
const robot = (page: Page, owner: string) => page.evaluate((name) => (window as unknown as Hook).__workforces.robotScreenPoint(name), owner);
const tip = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTip());

/** Passa o mouse no robô e lê a dica. A câmera ainda pode estar andando (o painel acabou de fechar): a cada leitura, mira de novo. */
async function tipOf(page: Page, owner: string): Promise<string | null> {
  const point = await robot(page, owner);
  if (!point) return null;
  await page.mouse.move(point.x - 2, point.y);
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(100);
  return tip(page);
}

test("a cota do Claude aparece no robô e em \"Meus agentes\" só para o dono (#92)", async () => {
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  const page = await office.login(ana);
  const other = await office.login(bia);
  await office.startAgent(ana);
  await expect.poll(() => tipOf(page, "ana"), { timeout: 20_000 }).toBe("A cota aparece depois da primeira resposta.");

  await page.getByRole("button", { name: "Meus agentes" }).click();
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await panel.locator(".xterm").click();
  await page.keyboard.type("cota");
  await page.keyboard.press("Enter");
  await expect(panel.locator(".agent-quota")).toContainText("5 horas: restam 37%", { timeout: 20_000 });
  await expect(panel.locator(".agent-quota")).toContainText("Semana: restam 88%");
  await panel.getByRole("button", { name: "Fechar" }).click();
  await expect(panel).toHaveCount(0);

  await expect.poll(() => tipOf(page, "ana"), { timeout: 20_000 }).toMatch(/^5 horas: restam 37% · renova .+\nSemana: restam 88% · renova .+$/);

  await expect.poll(() => robot(other, "ana")).not.toBeNull();
  await tipOf(other, "ana");
  await other.waitForTimeout(1_500);
  expect(await tipOf(other, "ana")).toBeNull();
});

test("a cota do Antigravity vem com os dois grupos de modelos; a IA que não sabe dizer avisa (#92)", async () => {
  const caio = await office.account("caio");
  const page = await office.login(caio);
  await office.startAgent(caio, undefined, { ai: "gemini" });
  await expect.poll(() => tipOf(page, "caio"), { timeout: 20_000 }).toBe("Modelos Gemini\n5 horas: restam 73%\nSemana: restam 61%\nClaude e GPT\n5 horas: restam 100%\nSemana: restam 50%");

  const duda = await office.account("duda");
  const dudaPage = await office.login(duda);
  await office.startAgent(duda, undefined, { ai: "codex" });
  await expect.poll(() => tipOf(dudaPage, "duda"), { timeout: 20_000 }).toBe("Sem cota para mostrar.");
});
