import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { AI_BIN, deskSpot, fakeClaude, startOffice, stubPicker, walkTo, type Office } from "../test/support/office.js";
import { SCENE_SIZE, demoAi, english, recordScene, toSecondMonitor, toyProject } from "./scene.js";

const DEMO_AGENT = fileURLToPath(new URL("./demo-agent.mjs", import.meta.url));
/** O que a ana pergunta ao agente dela em "My agents": só leitura, para o Claude não pedir permissão no meio da cena. */
const ASK = "what does cartTotal do? one line";

type Hook = { __workforces: { robotPointsOf(name: string): unknown[] } };
type Agents = { workforces: { agents: { list(): Promise<{ agentId: string; cols: number }[]>; stop(id: string): Promise<boolean> } } };
const WT_SIZE = fileURLToPath(new URL("./wt-size.ps1", import.meta.url));
/** Colunas do terminal do agente na cena: como o da colega, para a letra caber grande no painel. */
const COLS = 64;

/**
 * No Windows, o terminal do agente tem o tamanho da janela do Windows Terminal (120 colunas, letra pequena no GIF): a
 * gravação ajusta a janela que ela mesma abriu até umas 64 colunas. No Linux (o CI) o xterm já abre com 80.
 */
async function narrowTerminal(page: Page): Promise<void> {
  if (process.platform !== "win32") return;
  const cols = () => page.evaluate(async () => (await (window as unknown as Agents).workforces.agents.list())[0]?.cols ?? 0);
  let width = 700;
  for (let i = 0; i < 3; i++) {
    execFileSync("pwsh", ["-NoProfile", "-File", WT_SIZE, "-Title", "WorkForces · loja", "-Width", String(width), "-Height", "560"]);
    await page.waitForTimeout(1_000);
    const now = await cols();
    if (Math.abs(now - COLS) <= 3 || now === 0) return;
    width = Math.round((width * COLS) / now);
  }
}

let office: Office;
let scratch: string;
let page: Page | undefined;

/** Excluir agente (#83): a IA para e a janela do terminal dela fecha. Também quando a cena falha no meio. */
async function stopAgents(): Promise<void> {
  await page?.evaluate(async () => {
    const { agents } = (window as unknown as Agents).workforces;
    for (const agent of await agents.list()) await agents.stop(agent.agentId);
  });
}
test.beforeAll(async () => {
  office = await startOffice();
  scratch = mkdtempSync(join(tmpdir(), "wf-demo-bin-"));
});
test.afterAll(async () => {
  await stopAgents().catch(() => {});
  await office?.stop();
  rmSync(scratch, { recursive: true, force: true });
});

/** Espera o texto do terminal parar de mudar (o agente terminou de responder). */
async function settled(screen: Locator, quietMs = 3_000, timeout = 180_000): Promise<void> {
  const end = Date.now() + timeout;
  let last = await screen.innerText();
  let since = Date.now();
  while (Date.now() - since < quietMs) {
    if (Date.now() > end) throw new Error("o terminal não parou de mudar");
    await new Promise((resolve) => setTimeout(resolve, 300));
    const now = await screen.innerText();
    if (now !== last || /esc to interrupt/i.test(now)) {
      last = now;
      since = Date.now();
    }
  }
}

/** O Claude Code de verdade pronto para a cena, fora da gravação: pasta aceita e modo normal só nesta sessão (ver agent.ts). */
async function claudeReady(page: Page, terminal: Locator, screen: Locator): Promise<void> {
  await expect(screen).toContainText("Claude Code", { timeout: 90_000 });
  await settled(screen);
  await terminal.click();
  if (/trust this folder/i.test(await screen.innerText())) {
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await settled(screen);
  }
  for (let i = 0; i < 5 && /auto mode on|plan mode on|accept edits on|bypass/i.test(await screen.innerText()); i++) {
    await page.keyboard.press("Shift+Tab");
    await settled(screen, 1_500);
  }
}

test("cenas: chamar agente e digitar nele em My agents", async () => {
  const ana = await office.account("ana");
  const real = demoAi() === "claude";
  // No Linux (o CI) o agente abre no xterm; o de brinquedo entra no lugar do Claude quando não é a gravação local.
  const env: Record<string, string> = {
    ...(process.platform === "linux" ? { WF_TERMINAL: "xterm" } : {}),
    ...(real ? {} : { [AI_BIN.claude]: fakeClaude(scratch, "ana", DEMO_AGENT) }),
  };
  page = await office.login(ana, SCENE_SIZE, env);
  const app = office.appFor(page);
  await toSecondMonitor(app);
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([SCENE_SIZE.width, SCENE_SIZE.height]);
  await english(page);
  await stubPicker(app, toyProject());
  // Fora da gravação, a ana vai até a mesa dela (a primeira livre): o robô aparece ao lado dela, no meio da tela.
  await walkTo(page, deskSpot(office.map, "mesa-1"));
  await page.waitForTimeout(1_500);

  // Cena 1: "Call agent" → Claude, e o robô aparece na mesa da ana.
  const call = await recordScene(page, "call-agent");
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "Call agent" }).click();
  await page.waitForTimeout(900);
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  call.mark("wait");
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.robotPointsOf("ana").length), { timeout: 90_000 }).toBe(1);
  call.mark(null);
  await page.waitForTimeout(3_000);
  expect(await call.stop()).toBeGreaterThan(0);

  await narrowTerminal(page);
  // Cena 2: em "My agents", a ana digita no agente dela e ele responde.
  const myAgents = page.getByRole("button", { name: "My agents" });
  await myAgents.click();
  const terminal = page.getByRole("region", { name: "My agents" }).locator(".xterm-screen");
  const screen = terminal.locator(".xterm-rows");
  if (real) await claudeReady(page, terminal, screen);
  else await expect(screen).toContainText("toy agent", { timeout: 30_000 });
  await myAgents.click(); // fecha: a cena começa com o escritório
  await page.waitForTimeout(1_000);

  const typing = await recordScene(page, "my-agents");
  await page.waitForTimeout(600);
  await myAgents.click();
  await page.waitForTimeout(1_200);
  await terminal.click();
  await page.keyboard.type(ASK, { delay: 40 });
  await page.waitForTimeout(400);
  await page.keyboard.press("Enter");
  typing.mark("wait");
  if (real) await settled(screen);
  else await page.waitForTimeout(4_000);
  typing.mark(null);
  await page.waitForTimeout(2_500);
  expect(await typing.stop()).toBeGreaterThan(0);
});
