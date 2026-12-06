import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type ElectronApplication } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

// Os outros E2E abrem o agente por fora (pelo harness); estes clicam no menu como uma pessoa (#24, #34). O seletor de pastas do
// Windows é trocado no processo principal (app.evaluate), como a janela é redimensionada em support/office.ts.

type Folders = { folders?: { alias: string; path: string }[] };
const foldersOf = (dataDir: string): Folders => {
  const file = join(dataDir, "agents.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Folders) : {};
};
const WAITING = "Claude: escolha a pasta na janela do Windows…";

/** Troca o seletor de pastas do processo principal; cada chamada soma 1 em `globalThis.__wfPicked` (o teste confere que ele abriu). */
async function stubPicker(app: ElectronApplication, path: string | null): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    const marks = globalThis as unknown as { __wfPicked?: number };
    marks.__wfPicked = 0;
    dialog.showOpenDialog = (async () => {
      marks.__wfPicked = (marks.__wfPicked ?? 0) + 1;
      return chosen === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [chosen] };
    }) as typeof dialog.showOpenDialog;
  }, path);
}
const pickedCount = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __wfPicked?: number }).__wfPicked ?? 0);
const platformOf = (app: ElectronApplication) => app.evaluate(() => process.platform);
const UNSUPPORTED = "chamar agente só funciona no Windows por enquanto";

test("Chamar agente: cancelar o seletor não faz nada (fora do Windows, como no CI, só a recusa antes do seletor)", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  const app = office.appFor(page);
  await stubPicker(app, null);

  await page.getByRole("button", { name: "Chamar agente" }).click();
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  if ((await platformOf(app)) === "win32") {
    await expect.poll(() => pickedCount(app)).toBe(1);
    await expect(page.getByText(WAITING)).toBeHidden();
  } else {
    // Fora do Windows a recusa vem antes: o seletor nem abre (spec 12, "sem abrir o seletor à toa").
    await expect(page.getByText(UNSUPPORTED)).toBeVisible();
    expect(await pickedCount(app)).toBe(0);
  }
  expect(foldersOf(office.dataDirFor(page)).folders ?? []).toEqual([]);

  // O fundo de um modal cobre também o chat do canto (o modal vai para o body, fora das camadas do escritório).
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  await page.getByRole("button", { name: "Computadores", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Computadores" });
  await expect(dialog).toBeVisible();
  const chat = await page.getByRole("button", { name: "Chat", exact: true }).boundingBox();
  expect(chat).not.toBeNull();
  const covered = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest(".modal-backdrop") !== null, [chat!.x + chat!.width / 2, chat!.y + chat!.height / 2]);
  expect(covered).toBe(true);
  await dialog.getByRole("button", { name: "Fechar" }).click();
  await expect(dialog).toBeHidden();
});

test("Chamar agente: a pasta escolhida vira apelido (fora do Windows, como no CI, só a recusa antes do seletor)", async () => {
  const bia = await office.account("bia");
  const page = await office.login(bia);
  const app = office.appFor(page);
  const parent = mkdtempSync(join(tmpdir(), "wf-pasta-"));
  try {
    const folder = join(parent, "Meu Projeto Á");
    mkdirSync(folder);
    await stubPicker(app, folder);

    await page.getByRole("button", { name: "Chamar agente" }).click();
    await page.getByRole("button", { name: "Claude", exact: true }).click();
    if ((await platformOf(app)) === "win32") {
      await expect.poll(() => foldersOf(office.dataDirFor(page)).folders?.map((entry) => entry.alias) ?? []).toEqual(["meu-projeto-a"]);
      expect(await pickedCount(app)).toBe(1);
      await expect(page.getByText(WAITING)).toBeHidden();
    } else {
      // No runner (Linux) o seletor não abre; o registro da pasta é coberto pelos testes de unidade (pick-and-spawn, folders).
      await expect(page.getByText(UNSUPPORTED)).toBeVisible();
      expect(await pickedCount(app)).toBe(0);
      expect(foldersOf(office.dataDirFor(page)).folders ?? []).toEqual([]);
    }
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
