import { expect, test, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

const toggle = (page: Page) => page.getByRole("button", { name: "Meus agentes" }).click();
/** O contexto de WebGL do mapa do jogo continua de pé. */
const mapAlive = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(".game canvas")!;
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    return gl === null || !gl.isContextLost();
  });

test("sem placa de verdade, o terminal fica no desenho comum (#94)", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  await office.startAgent(ana);
  await toggle(page);
  const host = page.getByRole("region", { name: "Meus agentes" }).locator(".terminal-host");
  await expect(host).toHaveAttribute("data-renderer", "dom");
  await expect(host).toContainText("agente de brinquedo");
});

test("com a placa da máquina: se ela cai, o terminal segue legível; abrir e fechar não derruba o mapa (#94)", async () => {
  const bia = await office.account("bia");
  const page = await office.login(bia, undefined, undefined, { gpu: true });
  await office.startAgent(bia);
  await toggle(page);
  const panel = page.getByRole("region", { name: "Meus agentes" });
  const host = panel.locator(".terminal-host");
  await expect(host).toHaveAttribute("data-renderer", /gpu|dom/);
  test.skip((await host.getAttribute("data-renderer")) === "dom", "esta máquina não tem GPU");

  for (let i = 0; i < 30; i++) {
    await toggle(page);
    await expect(panel).toBeHidden();
    await toggle(page);
    await expect(host).toHaveAttribute("data-renderer", "gpu");
  }
  expect(await mapAlive(page)).toBe(true);

  await host.evaluate((element) => {
    for (const canvas of Array.from(element.querySelectorAll("canvas"))) canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  });
  // O complemento espera alguns segundos a placa voltar antes de desistir dela.
  await expect(host).toHaveAttribute("data-renderer", "dom");
  await expect(host).toContainText("agente de brinquedo");
  await panel.locator(".xterm").click();
  await page.keyboard.type("oi");
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("recebi: oi");
  expect(await mapAlive(page)).toBe(true);
});
