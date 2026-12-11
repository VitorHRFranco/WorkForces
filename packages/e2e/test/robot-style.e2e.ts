import { expect, test, type Page } from "@playwright/test";
import type { AppBridge, RobotStyle } from "@workforces/protocol";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type RobotView = { texture: string; accessory: string | null };
type HookWindow = { __workforces: { robotsOf(name: string): RobotView[] } };
type BridgeWindow = { workforces: AppBridge };

/** As texturas reais dos robôs da pessoa na cena dessa página. */
function robotsOf(page: Page, name: string): Promise<RobotView[]> {
  return page.evaluate((who) => (window as unknown as HookWindow).__workforces.robotsOf(who), name);
}

/** O estilo do robô guardado no perfil do app dessa página. */
function robotStyleOf(page: Page): Promise<RobotStyle | null> {
  return page.evaluate(() => (window as unknown as BridgeWindow).workforces.robotStyle.get());
}

test("personalizar o robô: ana escolhe vermelho com chapéu e bia vê na cena (#75)", async () => {
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  const anaPage = await office.login(ana);
  const biaPage = await office.login(bia);
  await office.startAgent(ana);

  // Antes de personalizar, o robô de ana aparece clássico e sem acessório na cena de bia.
  await expect.poll(() => robotsOf(biaPage, "ana"), { timeout: 15_000 }).toEqual([{ texture: "robot-classic", accessory: null }]);

  // Ana abre Personalizar → aba Robô, escolhe Vermelho e Chapéu, e salva.
  await anaPage.getByRole("button", { name: "Personalizar" }).click();
  const dialog = anaPage.getByRole("dialog", { name: "Personalizar" });
  await dialog.getByRole("button", { name: "Robô", exact: true }).click();
  await dialog.getByRole("button", { name: "Vermelho", exact: true }).click();
  await dialog.getByRole("button", { name: "Chapéu", exact: true }).click();
  await dialog.getByRole("button", { name: "Pronto" }).click();
  await expect(dialog).toBeHidden();

  expect(await robotStyleOf(anaPage)).toEqual({ v: 1, color: "red", accessory: "hat" });
  await expect.poll(() => robotsOf(biaPage, "ana")).toEqual([{ texture: "robot-red", accessory: "robot-acc-hat" }]);
  await expect.poll(() => robotsOf(anaPage, "ana")).toEqual([{ texture: "robot-red", accessory: "robot-acc-hat" }]);

  // Aleatório + Cancelar não manda nada ao servidor nem altera o perfil.
  await anaPage.getByRole("button", { name: "Personalizar" }).click();
  await dialog.getByRole("button", { name: "Robô", exact: true }).click();
  await dialog.getByRole("button", { name: "Aleatório" }).click();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toBeHidden();
  expect(await robotStyleOf(anaPage)).toEqual({ v: 1, color: "red", accessory: "hat" });
  expect(await robotsOf(biaPage, "ana")).toEqual([{ texture: "robot-red", accessory: "robot-acc-hat" }]);
});
