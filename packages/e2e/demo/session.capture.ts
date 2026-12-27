import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { parseOfficeMap } from "@workforces/protocol";
import { AI_BIN, PASSWORD, closeApp, deskSpot, fakeClaude, freePort, launchApp, pickFirstFreeDesk, positionOf, stubPicker, walkTo, type LaunchedApp } from "../test/support/office.js";
import { showCursor } from "./cursor.js";
import { DEMO_DIR, SCENE_SIZE, demoAi, recordScene, toyProject, type Recording } from "./scene.js";

/**
 * A gravação contínua das demonstrações (#48, #56): uma sessão só, vista pela janela da ana, que depois vira os mini GIFs
 * e o vídeo pelos cortes de `cortes.json`. A bia hospeda o escritório pelo app dela (no segundo monitor, fora da gravação),
 * e a ana entra pelo IP da rede.
 *
 * Câmera: com WF_DEMO_OBS=1, o OBS grava só a janela da ana em tela cheia no monitor principal (tools/demo/obs_record.py);
 * sem ela, o screencast do app (o CI e os ensaios). Agentes: WF_DEMO_AI=claude abre as IAs instaladas (só o Claude recebe
 * pedidos); sem ela, o agente de brinquedo no lugar de todas.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const MAP = parseOfficeMap(JSON.parse(readFileSync(join(ROOT, "assets", "map", "office.tmj"), "utf8")));
const DEMO_AGENT = fileURLToPath(new URL("./demo-agent.mjs", import.meta.url));
const OBS_RECORD = join(ROOT, "tools", "demo", "obs_record.py");
const OUT = join(DEMO_DIR, "session");
const OBS = process.env.WF_DEMO_OBS === "1";
const REAL = demoAi() === "claude";
/** O título da janela da ana: é por ele que o OBS acha a janela certa (a da bia também se chama WorkForces). */
const CAMERA_TITLE = "WorkForces demo";
const OFFICE_NAME = "Loja";
const OFFICE_PASSWORD = "loja-2026";
/** O que a ana pergunta ao Claude dela, e o que a bia pede ao dela: só leitura, sem pedir permissão no meio. */
const ANA_ASK = "what does cartTotal do? one line";
const BIA_ASK = "print config.env, then tell me in one line the shipping bug in cart.js";

type Hook = {
  __workforces: {
    robotPointsOf(name: string): { label: string; x: number; y: number }[];
    robotAisOf(name: string): string[];
    myDeskId(): string | null;
  };
};
type Agents = {
  workforces: { agents: { list(): Promise<{ agentId: string; cols: number; label: string; ai?: string; state: string }[]>; stop(id: string): Promise<boolean> } };
};
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;

/**
 * Nada de conta na tela: a abertura do agy mostra o e-mail e o nome da conta. Guarda o nome antes do @ quando aparece um
 * e-mail, e recusa qualquer tela com um dos dois (a gravação para antes de mostrar).
 */
const accountNames = new Set<string>([userInfo().username]);
function assertNoAccount(text: string, where: string): void {
  const email = text.match(EMAIL);
  if (email) accountNames.add(email[0].split("@")[0]!);
  const leak = email !== null || [...accountNames].some((name) => name.length > 2 && text.toLowerCase().includes(name.toLowerCase()));
  if (leak) throw new Error(`dado da conta na tela (${where}): a gravação para aqui e não é usada`);
}

/** Espera o agente começar a trabalhar e parar (o estado que a ponte lê da IA), sem depender do texto da tela. */
async function untilDone(page: Page, label: string, timeout = 180_000): Promise<void> {
  const state = () => page.evaluate(async (l) => (await (window as unknown as Agents).workforces.agents.list()).find((a) => a.label === l)?.state ?? "gone", label);
  await expect.poll(state, { timeout: 20_000 }).toBe("working").catch(() => {});
  // Entre uma ferramenta e outra a IA fica parada por instantes: só conta como pronta 3 s seguidos sem trabalhar.
  const end = Date.now() + timeout;
  let quietSince = Date.now();
  while (Date.now() - quietSince < 3_000) {
    if (Date.now() > end) throw new Error(`o agente ${label} não terminou`);
    await page.waitForTimeout(400);
    if ((await state()) === "working") quietSince = Date.now();
  }
}

/** Os tempos de cada trecho e das marcas, em ms desde o começo da gravação: o make_gif corta e acelera por eles. */
class Cuts {
  private t0 = Date.now();
  private readonly scenes: { name: string; from: number; to?: number }[] = [];
  private readonly marks: { kind: "walk" | "wait"; from: number; to?: number }[] = [];
  /** `already`: quantos ms o vídeo já tinha quando o roteiro soube que ele começou. */
  started(already = 0): void {
    this.t0 = Date.now() - already;
  }
  now(): number {
    return Date.now() - this.t0;
  }
  start(name: string): void {
    this.scenes.push({ name, from: this.now() });
  }
  end(): void {
    this.scenes.at(-1)!.to = this.now();
  }
  mark(kind: "walk" | "wait" | null): void {
    const open = this.marks.at(-1);
    if (open && open.to === undefined) open.to = this.now();
    if (kind) this.marks.push({ kind, from: this.now() });
  }
  /** `stopAt`: onde o roteiro estava ao parar o OBS; o cortador compara com a duração do vídeo e corrige os quadros perdidos. */
  save(video: string | null, stopAt?: number): void {
    writeFileSync(join(OUT, "cortes.json"), JSON.stringify({ video, stopAt, scenes: this.scenes, marks: this.marks }, null, 2));
  }
}

let dir: string;
const apps: ElectronApplication[] = [];
const pages: Page[] = [];
const dataDirs: string[] = [];
test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-demo-session-"));
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
});
test.afterEach(async ({}, info) => {
  // A gravação falhou: as telas e os logs das duas dizem onde o roteiro parou (o workflow sobe o test-results).
  if (info.status !== info.expectedStatus) {
    for (const [i, page] of pages.entries()) await page.screenshot({ path: info.outputPath(`tela-${i}.png`), timeout: 10_000 }).catch(() => {});
    for (const [i, data] of dataDirs.entries()) cpSync(join(data, "logs"), info.outputPath(`logs-${i}`), { recursive: true, force: true });
  }
});
test.afterAll(async () => {
  if (OBS) execFileSync("python", [OBS_RECORD, "restore"], { stdio: "inherit" });
  for (const page of pages) await stopAgents(page).catch(() => {});
  await Promise.all(apps.map((app) => closeApp(app)));
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function open(name: string, options: Parameters<typeof launchApp>[1]): Promise<LaunchedApp> {
  const launched = await launchApp(dir, { name, ...options });
  apps.push(launched.app);
  pages.push(launched.page);
  dataDirs.push(launched.dataDir);
  return launched;
}

/** Fechar agente (#83): a IA para e a janela dela fecha. */
async function stopAgents(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const { agents } = (window as unknown as Agents).workforces;
    for (const agent of await agents.list()) await agents.stop(agent.agentId);
  });
}

/**
 * A janela da ana: no OBS, tela cheia no monitor principal e com título próprio; no ensaio, 1280 × 720 no segundo monitor.
 * Outro programa pode mexer na janela logo que ela aparece: confere o tamanho dentro da página e repete até acertar.
 */
async function placeCamera(app: ElectronApplication, page: Page): Promise<void> {
  const want = OBS ? { width: 1920, height: 1080 } : { width: SCENE_SIZE.width, height: SCENE_SIZE.height };
  for (let attempt = 0; attempt < 6; attempt++) {
    await app.evaluate(({ BrowserWindow, screen }, { obs, title }) => {
      const win = BrowserWindow.getAllWindows()[0]!;
      win.removeAllListeners("page-title-updated");
      win.on("page-title-updated", (event) => event.preventDefault());
      win.setTitle(title);
      if (obs) {
        win.setFullScreen(false);
        win.setBounds(screen.getPrimaryDisplay().bounds);
        win.setFullScreen(true);
        return;
      }
      const other = screen.getAllDisplays().find((display) => display.id !== screen.getPrimaryDisplay().id);
      if (other) win.setPosition(other.workArea.x + 20, other.workArea.y + 20);
      win.setContentSize(1280, 720);
    }, { obs: OBS, title: CAMERA_TITLE });
    await page.waitForTimeout(1_500);
    const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
    if (size.width === want.width && size.height === want.height && (!OBS || (await onPrimary(app)))) return;
  }
  throw new Error(`a janela da ana não ficou em ${want.width}x${want.height}${OBS ? " no monitor principal" : ""}: a gravação não começa`);
}

/** No OBS, a janela da ana tem de cobrir o monitor principal inteiro (e não estar em tela cheia no segundo). */
async function onPrimary(app: ElectronApplication): Promise<boolean> {
  const where = await app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    return { win: win.getBounds(), primary: screen.getPrimaryDisplay().bounds, full: win.isFullScreen() };
  });
  console.log(`janela da ana: ${JSON.stringify(where)}`);
  const { win, primary } = where;
  return where.full && win.x === primary.x && win.y === primary.y && win.width === primary.width && win.height === primary.height;
}

/** O app da bia fica no segundo monitor, fora da gravação. */
async function aside(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow, screen }) => {
    const other = screen.getAllDisplays().find((display) => display.id !== screen.getPrimaryDisplay().id);
    const win = BrowserWindow.getAllWindows()[0];
    if (other && win) win.setPosition(other.workArea.x + 20, other.workArea.y + 760);
  });
}

const robotCount = (page: Page, owner: string) => page.evaluate((who) => (window as unknown as Hook).__workforces.robotPointsOf(who).length, owner);

/** Espera o robô aparecer; se não vier, o erro leva os avisos que o app mostrou nesse tempo (o motivo da recusa). */
async function robotArrives(page: Page, owner: string, count: number): Promise<void> {
  const said = new Set<string>();
  const end = Date.now() + 90_000;
  while ((await robotCount(page, owner)) !== count) {
    for (const text of await page.locator('[role="status"], [role="alert"]').allInnerTexts()) if (text.trim()) said.add(text.trim());
    if (Date.now() > end) throw new Error(`o robô de ${owner} não apareceu; o app disse: ${[...said].join(" | ") || "nada"}`);
    await page.waitForTimeout(200);
  }
}

async function deskOf(page: Page): Promise<string> {
  const id = await page.evaluate(() => (window as unknown as Hook).__workforces.myDeskId());
  if (!id) throw new Error("sem mesa");
  return id;
}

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

/** O Claude de verdade pronto, fora dos cortes: pasta aceita e modo normal só nesta sessão (nada é salvo). */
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

/**
 * Codex e agy na primeira vez numa pasta perguntam se confiam nela, fora dos cortes. No agy o "Yes" vem marcado; no Codex,
 * se o marcado não for o "Yes", desce um. A resposta vale só para a pasta de brinquedo.
 */
async function trustFolder(page: Page, terminal: Locator, screen: Locator): Promise<void> {
  await settled(screen, 3_000, 90_000);
  const text = await screen.innerText();
  if (!/trust/i.test(text)) return;
  await terminal.click();
  if (!/[›❯>]\s*(1\.\s*)?Yes/.test(text)) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await settled(screen, 3_000, 90_000);
}

function agentEnv(name: string): Record<string, string> {
  if (REAL) return process.platform === "linux" ? { WF_TERMINAL: "xterm" } : {};
  const program = fakeClaude(dir, name, DEMO_AGENT);
  return {
    ...(process.platform === "linux" ? { WF_TERMINAL: "xterm" } : {}),
    ...Object.fromEntries(Object.values(AI_BIN).map((bin) => [bin, program])),
  };
}

test("gravação contínua das demonstrações", async () => {
  test.setTimeout(900_000);
  const cuts = new Cuts();
  const site = toyProject("site");
  const loja = toyProject("loja");

  // 0. Fora da gravação: a bia cria o escritório pelo app dela, na rede local, e ainda não entra.
  const port = await freePort();
  const bia = await open("bia", { firstPort: port, env: agentEnv("bia") });
  await aside(bia.app);
  await bia.page.getByRole("button", { name: "Criar escritório" }).click();
  await bia.page.getByRole("textbox", { name: "Nome do escritório" }).fill(OFFICE_NAME);
  await bia.page.locator("input[type=password]").fill(OFFICE_PASSWORD);
  await expect(bia.page.getByRole("radio", { name: /Hospedar LAN/ })).toBeChecked();
  const lan = await bia.page.getByRole("combobox", { name: "Endereço na rede" }).inputValue();
  expect(lan).not.toBe("");
  await bia.page.getByRole("button", { name: "Criar e entrar" }).click();
  await expect(bia.page.getByRole("heading", { name: `Entrar em ${OFFICE_NAME}` })).toBeVisible({ timeout: 60_000 });

  const ana = await open("ana", { lang: "en", env: agentEnv("ana") });
  await placeCamera(ana.app, ana.page);
  const page = ana.page;
  await page.getByRole("button", { name: "Join an office" }).waitFor();
  await showCursor(page);
  await page.waitForTimeout(1_500);

  if (OBS && !(await onPrimary(ana.app))) throw new Error("a janela da ana saiu do monitor principal: a gravação não começa");
  if (process.env.WF_DEMO_PLACE_ONLY) {
    // Ensaio do enquadramento: só abre a janela da ana, mostra onde ela ficou e para, sem gravar nada.
    await page.waitForTimeout(Number(process.env.WF_DEMO_PLACE_ONLY) || 5_000);
    return;
  }
  let screencast: Recording | null = null;
  let already = 0;
  if (OBS) {
    const said = execFileSync("python", [OBS_RECORD, "start", CAMERA_TITLE], { encoding: "utf8" }).trim();
    console.log(said);
    already = Number(/OBS gravando (\d+)/.exec(said)?.[1] ?? 0);
  } else screencast = await recordScene(page, "session");
  cuts.started(already);
  await page.waitForTimeout(800);

  // 1. A ana entra pelo IP da rede e pela porta que o app da bia mostrou.
  cuts.start("join");
  await page.getByRole("button", { name: "Join an office" }).click();
  await page.waitForTimeout(500);
  // O campo da porta já vem com 4600 (e aceita 5 dígitos): limpa antes de digitar, como uma pessoa faria.
  for (const [name, value, delay] of [["IP", lan, 60], ["Port", String(port), 70]] as const) {
    const box = page.getByRole("textbox", { name });
    await box.fill("");
    await box.pressSequentially(value, { delay });
  }
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("textbox", { name: "Password", exact: true }).pressSequentially(PASSWORD, { delay: 25 });
  await page.getByRole("textbox", { name: "Office password" }).pressSequentially(OFFICE_PASSWORD, { delay: 40 });
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForFunction(() => "__workforces" in window, undefined, { timeout: 60_000 });
  await page.waitForTimeout(1_200);
  await pickFirstFreeDesk(page);
  await page.waitForTimeout(1_800);
  cuts.end();
  const anaDesk = await deskOf(page);

  // 2. A bia entra também (o escritório é dela: sem a senha do escritório) e vem cumprimentar.
  cuts.start("arrive");
  await bia.page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
  await bia.page.getByRole("button", { name: "Entrar", exact: true }).click();
  await bia.page.waitForFunction(() => "__workforces" in window, undefined, { timeout: 60_000 });
  await pickFirstFreeDesk(bia.page);
  const biaDesk = await deskOf(bia.page);
  const anaSpot = await positionOf(bia.page, "ana");
  cuts.mark("walk");
  await walkTo(bia.page, anaSpot ? { x: anaSpot.x + 40, y: anaSpot.y } : deskSpot(MAP, anaDesk));
  cuts.mark(null);
  await bia.page.getByRole("button", { name: "Chat", exact: true }).click();
  await bia.page.keyboard.type("hi ana! welcome to the shop 👋", { delay: 20 });
  await bia.page.keyboard.press("Enter");
  await bia.page.keyboard.press("Escape");
  await page.waitForTimeout(2_500);
  cuts.end();

  // 3. A ana personaliza o personagem.
  cuts.start("customize");
  await page.getByRole("button", { name: "Customize character" }).click();
  const dialog = page.getByRole("dialog", { name: "Customize" });
  const pick = async (name: string) => {
    await dialog.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(650);
  };
  await page.waitForTimeout(600);
  await pick("Hair");
  await pick("Short");
  await pick("Quiff");
  await pick("Clothes");
  await pick("Color");
  await dialog.getByLabel("Other color: Tops").fill("#3a7d44");
  await page.waitForTimeout(650);
  await pick("Extras");
  await pick("Bow tie");
  await pick("With");
  await pick("Done");
  await expect(dialog).toBeHidden();
  await page.waitForTimeout(1_500);
  cuts.end();

  // Fora dos cortes: a ana vai até a mesa dela, e a bia volta para a dela.
  await Promise.all([walkTo(page, deskSpot(MAP, anaDesk)), walkTo(bia.page, deskSpot(MAP, biaDesk))]);
  await stubPicker(ana.app, site);
  await page.waitForTimeout(800);

  // 4. A ana chama as três IAs: um robô para cada, com o logo da IA.
  cuts.start("call-agent");
  for (const [i, ai] of ["Claude", "Codex", "Gemini"].entries()) {
    await page.getByRole("button", { name: "Call agent" }).click();
    await page.waitForTimeout(900);
    await page.getByRole("button", { name: ai, exact: true }).click();
    cuts.mark("wait");
    await robotArrives(page, "ana", i + 1);
    // O app pede 5 s entre um "Chamar agente" e outro.
    await page.waitForTimeout(i < 2 ? 5_200 : 1_000);
    cuts.mark(null);
    await page.waitForTimeout(800);
  }
  await page.waitForTimeout(1_500);
  cuts.end();

  // Fora dos cortes: os terminais da ana estreitos, e as três IAs prontas (pasta aceita; o Claude no modo normal).
  const myAgents = page.getByRole("button", { name: "My agents" });
  const panel = page.getByRole("region", { name: "My agents" });
  const terminal = panel.locator(".xterm-screen");
  const screen = terminal.locator(".xterm-rows");
  const labels = await page.evaluate(async () => (await (window as unknown as Agents).workforces.agents.list()).map((a) => ({ ai: a.ai ?? "claude", label: a.label })));
  const labelOf = (ai: string) => labels.find((entry) => entry.ai === ai)!.label;
  const tab = (ai: string) => panel.getByRole("button", { name: new RegExp(`^${labelOf(ai)},`) });
  await myAgents.click();
  for (const ai of ["claude", "codex", "gemini"]) {
    await tab(ai).click();
    if (!REAL) continue;
    if (ai === "claude") await claudeReady(page, terminal, screen);
    else await trustFolder(page, terminal, screen);
    if (ai === "gemini") {
      // A abertura do agy (com a conta) não sai com /clear: um aquecimento curto a empurra para fora do terminal visível.
      const opening = await screen.innerText();
      const email = opening.match(EMAIL);
      if (email) accountNames.add(email[0].split("@")[0]!);
      await terminal.click();
      await page.keyboard.type("reply with the numbers 1 to 40, one per line, nothing else");
      await page.keyboard.press("Enter");
      await untilDone(page, labelOf("gemini"));
      await settled(screen, 2_000);
    }
    assertNoAccount(await screen.innerText(), ai);
  }
  await myAgents.click();
  await page.waitForTimeout(800);

  // 5. Em "My agents", a ana usa as três IAs: a mesma pergunta curta para o Claude, o Codex e o agy.
  cuts.start("my-agents");
  await myAgents.click();
  await page.waitForTimeout(1_000);
  for (const ai of ["claude", "codex", "gemini"]) {
    await tab(ai).click();
    await page.waitForTimeout(700);
    await terminal.click();
    await page.keyboard.type(ANA_ASK, { delay: 35 });
    await page.keyboard.press("Enter");
    cuts.mark("wait");
    if (REAL) await untilDone(page, labelOf(ai));
    else await page.waitForTimeout(3_000);
    if (REAL) await settled(screen, 2_000);
    cuts.mark(null);
    assertNoAccount(await screen.innerText(), ai);
    await page.waitForTimeout(1_800);
  }
  await myAgents.click();
  await page.waitForTimeout(600);
  cuts.end();

  // 6. Botão direito no robô do Codex: renomear.
  cuts.start("rename");
  const [ais, robots] = await page.evaluate(() => {
    const h = (window as unknown as Hook).__workforces;
    return [h.robotAisOf("ana"), h.robotPointsOf("ana")] as const;
  });
  const codex = robots[ais.indexOf("codex")] ?? robots[1]!;
  await page.mouse.click(codex.x, codex.y, { button: "right" });
  const menu = page.getByRole("group", { name: /^Options for / });
  await expect(menu).toBeVisible();
  await page.waitForTimeout(700);
  await menu.getByRole("button", { name: "Rename" }).click();
  const field = menu.getByRole("textbox", { name: "Agent name" });
  await field.fill("");
  await field.pressSequentially("checkout", { delay: 60 });
  await page.waitForTimeout(400);
  await menu.getByRole("button", { name: "Save" }).click();
  await page.waitForTimeout(2_000);
  cuts.end();

  // Fora dos cortes: a bia chama o Claude dela, pelo app dela, e o deixa pronto.
  await stubPicker(bia.app, loja);
  await bia.page.getByRole("button", { name: "Chamar agente" }).click();
  await bia.page.getByRole("button", { name: "Claude", exact: true }).click();
  await robotArrives(bia.page, "bia", 1);
  await bia.page.getByRole("button", { name: "Meus agentes" }).click();
  const biaTerminal = bia.page.getByRole("region", { name: "Meus agentes" }).locator(".xterm-screen");
  const biaScreen = biaTerminal.locator(".xterm-rows");
  if (REAL) await claudeReady(bia.page, biaTerminal, biaScreen);
  await page.waitForTimeout(1_000);

  // 7. A ana vai até a mesa da bia e vê o Claude dela trabalhando, com o token mascarado.
  cuts.start("watch-colleague");
  cuts.mark("walk");
  await walkTo(page, deskSpot(MAP, biaDesk));
  cuts.mark(null);
  const desk = page.getByRole("region", { name: "Desk terminal" }).locator(".xterm-rows");
  await expect(desk).toBeVisible();
  await page.waitForTimeout(900);
  await biaTerminal.click();
  if (REAL) {
    await bia.page.keyboard.type(BIA_ASK, { delay: 30 });
    await bia.page.keyboard.press("Enter");
  }
  cuts.mark("wait");
  await expect(desk).toContainText("••••", { timeout: 120_000 });
  if (REAL) await untilDone(bia.page, "loja");
  if (REAL) await settled(desk, 2_000);
  assertNoAccount(await desk.innerText(), "mesa da bia");
  cuts.mark(null);
  await page.waitForTimeout(2_000);
  cuts.end();

  // 8. Chat: a ana marca a bia, a bia responde, e a ana reage.
  cuts.start("chat");
  await page.keyboard.press("Enter");
  await page.keyboard.type("@bia nice catch!", { delay: 45 });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1_000);
  await bia.page.getByRole("button", { name: "Chat", exact: true }).click();
  await bia.page.keyboard.type("thanks! fixing it now", { delay: 20 });
  await bia.page.keyboard.press("Enter");
  await page.waitForTimeout(1_200);
  await page.getByRole("group", { name: "Reactions" }).getByRole("button").first().click();
  await page.waitForTimeout(2_500);
  cuts.end();

  // 9. A ana volta à mesa dela e exclui os agentes: os robôs saem e as janelas fecham.
  await page.keyboard.press("Escape");
  await walkTo(page, deskSpot(MAP, anaDesk));
  await page.waitForTimeout(800);
  cuts.start("end");
  await stopAgents(page);
  await expect.poll(() => robotCount(page, "ana"), { timeout: 30_000 }).toBe(0);
  await page.waitForTimeout(2_000);
  cuts.end();

  let video: string | null = null;
  const stopAt = cuts.now();
  if (OBS) video = execFileSync("python", [OBS_RECORD, "stop"], { encoding: "utf8" }).trim();
  else await screencast!.stop();
  cuts.save(video, OBS ? stopAt : undefined);
  await stopAgents(bia.page);
  await bia.page.waitForTimeout(5_000); // a ponte sai e a janela do terminal fecha antes de o app fechar
});
