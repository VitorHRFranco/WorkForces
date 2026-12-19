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

async function hoverRobot(page: Page, owner: string) {
  await expect.poll(() => robot(page, owner), { timeout: 15_000 }).not.toBeNull();
  const point = (await robot(page, owner))!;
  await page.mouse.move(point.x - 5, point.y);
  await page.mouse.move(point.x, point.y);
}

test("a cota do Claude aparece no robô e em \"Meus agentes\" só para o dono (#92)", async () => {
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  const page = await office.login(ana);
  const other = await office.login(bia);
  await office.startAgent(ana);
  await hoverRobot(page, "ana");
  await expect.poll(() => tip(page)).toBe("A cota aparece depois da primeira resposta.");

  await page.getByRole("button", { name: "Meus agentes" }).click();
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await panel.locator(".xterm").click();
  await page.keyboard.type("cota");
  await page.keyboard.press("Enter");
  await expect(panel.locator(".agent-quota")).toContainText("5 horas: restam 37%", { timeout: 20_000 });
  await expect(panel.locator(".agent-quota")).toContainText("Semana: restam 88%");
  await panel.getByRole("button", { name: "Fechar" }).click();
  await expect(panel).toHaveCount(0);

  await hoverRobot(page, "ana");
  await expect.poll(() => tip(page), { timeout: 15_000 }).toMatch(/^5 horas: restam 37% · renova .+\nSemana: restam 88% · renova .+$/);

  await hoverRobot(other, "ana");
  await other.waitForTimeout(1_000);
  expect(await tip(other)).toBeNull();
});

test("a cota do Antigravity vem com os dois grupos de modelos; a IA que não sabe dizer avisa (#92)", async () => {
  const caio = await office.account("caio");
  const page = await office.login(caio);
  await office.startAgent(caio, undefined, { ai: "gemini" });
  await hoverRobot(page, "caio");
  await expect.poll(() => tip(page), { timeout: 20_000 }).toBe("Modelos Gemini\n5 horas: restam 73%\nSemana: restam 61%\nClaude e GPT\n5 horas: restam 100%\nSemana: restam 50%");

  const duda = await office.account("duda");
  const dudaPage = await office.login(duda);
  await office.startAgent(duda, undefined, { ai: "codex" });
  await hoverRobot(dudaPage, "duda");
  await expect.poll(() => tip(dudaPage), { timeout: 20_000 }).toBe("Sem cota para mostrar.");
});
