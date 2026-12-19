import { readFileSync } from "node:fs";
import { join } from "node:path";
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

test("a opção Aceleração por GPU fica gravada e, ao reabrir, o app não usa a placa; mapa e terminal funcionam (#94)", async () => {
  const caio = await office.account("caio");
  const before = await office.login(caio, undefined, undefined, { gpu: true });
  await before.keyboard.press("Escape");
  await before.getByRole("dialog", { name: "Pausa" }).getByRole("button", { name: "Configurações" }).click();
  await before.getByRole("tab", { name: "Gráficos" }).click();
  const box = before.getByRole("dialog", { name: "Configurações" }).getByRole("checkbox", { name: "Aceleração por GPU" });
  await expect(box).toBeChecked();
  await box.uncheck();
  const dataDir = office.dataDirFor(before);
  await expect.poll(() => (JSON.parse(readFileSync(join(dataDir, "profile.json"), "utf8")) as { gpu?: boolean }).gpu).toBe(false);
  await office.closeApp(office.appFor(before));

  const { app, page } = await office.launchApp({ dataDir, gpu: true });
  await page.waitForFunction(() => "__workforces" in window);
  expect(await app.evaluate(({ app }) => app.getGPUFeatureStatus().gpu_compositing)).toMatch(/disabled/);
  expect(await mapAlive(page)).toBe(true);
  await office.startAgent(caio);
  await toggle(page);
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await expect(panel.locator(".terminal-host")).toHaveAttribute("data-renderer", "dom");
  await panel.locator(".xterm").click();
  await page.keyboard.type("oi");
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("recebi: oi");
});
