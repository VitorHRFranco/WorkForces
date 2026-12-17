import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type ElectronApplication } from "@playwright/test";
import { AI_BIN, closeAgentTerminals, startOffice, stubPicker, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

// Os outros E2E abrem o agente por fora (pelo harness); estes clicam no menu como uma pessoa (#24, #34). O seletor de pastas do
// sistema é trocado no processo principal (app.evaluate), como a janela é redimensionada em support/office.ts.

type Folders = { folders?: { alias: string; path: string }[] };
const foldersOf = (dataDir: string): Folders => {
  const file = join(dataDir, "agents.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Folders) : {};
};
const waitingText = (name: string) => `${name}: escolha a pasta na janela que vai abrir…`;
const WAITING = waitingText("Claude");
const pickedCount = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __wfPicked?: number }).__wfPicked ?? 0);
/**
 * O agente de brinquedo no lugar do Claude Code, em todo sistema: no Windows, rodando local, o Claude de verdade abria e
 * parava perguntando se confia na pasta temporária. No Linux (#16) ele abre no xterm do runner.
 */
const agentEnv = (name: string): Record<string, string> => ({
  ...(process.platform === "linux" ? { WF_TERMINAL: "xterm" } : {}),
  ...Object.fromEntries(Object.values(AI_BIN).map((bin) => [bin, office.fakeClaude(name)])),
});

test("Chamar agente: cancelar o seletor não faz nada", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana, undefined, agentEnv("ana"));
  const app = office.appFor(page);
  await stubPicker(app, null);

  await page.getByRole("button", { name: "Chamar agente" }).click();
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  await expect.poll(() => pickedCount(app)).toBe(1);
  await expect(page.getByText(WAITING)).toBeHidden();
  expect(foldersOf(office.dataDirFor(page)).folders ?? []).toEqual([]);

  // O fundo de um modal cobre também o chat do canto (o modal vai para o body, fora das camadas do escritório).
  await page.keyboard.press("Escape");
  const dialog = page.getByRole("dialog", { name: "Pausa" });
  await expect(dialog).toBeVisible();
  const chat = await page.getByRole("button", { name: "Chat", exact: true }).boundingBox();
  expect(chat).not.toBeNull();
  const covered = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest(".modal-backdrop") !== null, [chat!.x + chat!.width / 2, chat!.y + chat!.height / 2]);
  expect(covered).toBe(true);
  await dialog.getByRole("button", { name: "Continuar" }).click();
  await expect(dialog).toBeHidden();
});

test("Chamar agente: IA que não está instalada fica apagada; instalada com o app aberto, o clique a encontra (#9)", async () => {
  const leo = await office.account("leo");
  const dir = mkdtempSync(join(tmpdir(), "wf-sem-codex-"));
  try {
    const program = join(dir, "codex.cmd");
    const page = await office.login(leo, undefined, { ...agentEnv("leo"), [AI_BIN.codex]: program });
    const app = office.appFor(page);
    await stubPicker(app, null);
    await page.getByRole("button", { name: "Chamar agente" }).click();
    const codex = page.getByRole("button", { name: "Codex", exact: true });
    await expect(codex).toHaveClass(/is-missing/);
    await expect(page.getByRole("button", { name: "Claude", exact: true })).not.toHaveClass(/is-missing/);
    await codex.hover();
    await expect(codex.getByText("Não encontrado")).toBeVisible();
    await codex.click();
    await expect(page.getByText("não achei o Codex neste computador")).toBeVisible();
    expect(await pickedCount(app)).toBe(0);

    writeFileSync(program, "");
    await codex.click();
    await expect(page.getByText("Codex encontrado")).toBeVisible();
    await expect(codex).not.toHaveClass(/is-missing/);
    await codex.click();
    await expect.poll(() => pickedCount(app)).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const name of ["Claude", "Codex", "Gemini"]) test(`Chamar agente (${name}): a pasta escolhida vira apelido e, no Linux, o agente abre no terminal e aparece em Meus agentes`, async () => {
  const user = `bia-${name.toLowerCase()}`;
  const bia = await office.account(user);
  const page = await office.login(bia, undefined, agentEnv(user));
  const app = office.appFor(page);
  const parent = mkdtempSync(join(tmpdir(), "wf-pasta-"));
  try {
    const folder = join(parent, "Meu Projeto Á");
    mkdirSync(folder);
    await stubPicker(app, folder);

    await page.getByRole("button", { name: "Chamar agente" }).click();
    await page.getByRole("button", { name, exact: true }).click();
    await expect.poll(() => foldersOf(office.dataDirFor(page)).folders?.map((entry) => entry.alias) ?? []).toEqual(["meu-projeto-a"]);
    expect(await pickedCount(app)).toBe(1);
    await expect(page.getByText(waitingText(name))).toBeHidden();
    if (process.platform === "linux") {
      // O app abriu o xterm, o invólucro recebeu o start pelo canal e o agente entrou no escritório como da bia.
      await page.getByRole("button", { name: "Meus agentes" }).click();
      const panel = page.getByRole("region", { name: "Meus agentes" });
      await expect(panel).toContainText("agente de brinquedo", { timeout: 30_000 });
      await expect(panel).toContainText("token de teste: ••••");
      // A ponte certa abriu: é a IA que ela diz ao escritório.
      const ais = () => page.evaluate((who) => (window as unknown as { __workforces: { robotAisOf(name: string): string[] } }).__workforces.robotAisOf(who), user);
      await expect.poll(ais).toEqual([name.toLowerCase()]);
    }
  } finally {
    closeAgentTerminals();
    rmSync(parent, { recursive: true, force: true });
  }
});

test("Os avisos se empilham: o do Chamar agente e o de menção aparecem juntos sem um cobrir o outro (#64)", async () => {
  const ana = await office.account("ana-avisos");
  const bia = await office.account("bia-avisos");
  const page = await office.login(ana, undefined, agentEnv("ana-avisos"));
  const biaPage = await office.login(bia);
  // O seletor de pastas fica aberto: o aviso "escolha a pasta" não some.
  await office.appFor(page).evaluate(({ dialog }) => {
    dialog.showOpenDialog = (() => new Promise(() => {})) as typeof dialog.showOpenDialog;
  });
  await page.getByRole("button", { name: "Chamar agente" }).click();
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  const waiting = page.getByText(WAITING);
  await expect(waiting).toBeVisible();

  await biaPage.keyboard.press("Enter");
  await biaPage.getByRole("combobox", { name: "Mensagem" }).fill("@ana-avisos olha isso");
  await biaPage.getByRole("combobox", { name: "Mensagem" }).press("Enter");
  const mention = page.getByText("bia-avisos mencionou você");
  await expect(mention).toBeVisible();
  await expect(waiting).toBeVisible();
  const a = (await waiting.boundingBox())!;
  const b = (await mention.boundingBox())!;
  const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect(overlap).toBe(false);
});
