import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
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

test("Chamar agente: cancelar o seletor não faz nada", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  await office.appFor(page).evaluate(({ dialog }) => {
    dialog.showOpenDialog = (async () => ({ canceled: true, filePaths: [] })) as typeof dialog.showOpenDialog;
  });

  await page.getByRole("button", { name: "Chamar agente" }).click();
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  await expect(page.getByText(WAITING)).toBeHidden();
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

test("Chamar agente: a pasta escolhida vira apelido", async () => {
  const bia = await office.account("bia");
  const page = await office.login(bia);
  const folder = join(mkdtempSync(join(tmpdir(), "wf-pasta-")), "Meu Projeto Á");
  mkdirSync(folder);
  await office.appFor(page).evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog;
  }, folder);

  await page.getByRole("button", { name: "Chamar agente" }).click();
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  await expect.poll(() => foldersOf(office.dataDirFor(page)).folders?.map((entry) => entry.alias) ?? []).toEqual(["meu-projeto-a"]);
  // O agente pode abrir ou não no runner: o teste só confere que o aviso saiu do "escolha a pasta…".
  await expect(page.getByText(WAITING)).toBeHidden();
});
