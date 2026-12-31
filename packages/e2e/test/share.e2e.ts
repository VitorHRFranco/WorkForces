import { expect, test, type Page } from "@playwright/test";
import { deskSpot, startOffice, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

/** Tira o foco do terminal: o teclado volta a andar com o avatar. */
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

test("compartilhar o agente: ana deixa bia digitar; carla só assiste; bia sai da mesa e a permissão não volta (#73)", async () => {
  test.setTimeout(120_000);
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  const carla = await office.account("carla");
  // Quem aparece primeiro fica com a primeira mesa livre: ana na mesa-1.
  const anaPage = await office.login(ana);
  const biaPage = await office.login(bia);
  const carlaPage = await office.login(carla);
  await office.startAgent(ana);

  const biaPanel = biaPage.getByRole("region", { name: "Terminal da mesa" });
  const carlaPanel = carlaPage.getByRole("region", { name: "Terminal da mesa" });
  await walkTo(biaPage, deskSpot(office.map, "mesa-1"));
  await walkTo(carlaPage, deskSpot(office.map, "mesa-1"));
  await expect(biaPanel).toContainText("agente de brinquedo");
  await expect(carlaPanel).toContainText("agente de brinquedo");

  // Ana libera bia em "Meus agentes": "Permitir uso de IA" mostra quem está na mesa, todos sem permissão.
  await anaPage.getByRole("button", { name: "Meus agentes" }).click();
  const own = anaPage.getByRole("region", { name: "Meus agentes" });
  await own.getByRole("button", { name: "Permitir uso de IA" }).click();
  await expect(own.getByRole("button", { name: "carla", exact: true, pressed: false })).toBeVisible();
  await expect(own.getByRole("button", { name: "bia", exact: true, pressed: false })).toBeVisible();
  await own.getByRole("button", { name: "bia", exact: true }).click();
  // Escolher fecha a lista: embaixo do botão fica só quem pode, e o foco volta para o botão.
  await expect(own.getByRole("button", { name: "bia", exact: true, pressed: true })).toBeVisible();
  await expect(own.getByRole("button", { name: "carla", exact: true })).toHaveCount(0);
  await expect(own.getByRole("button", { name: "Permitir uso de IA", expanded: false })).toBeFocused();

  await expect(biaPanel).toContainText("Você pode digitar neste agente");
  await expect(biaPanel).toContainText("você digita aqui");
  await expect(carlaPanel).toContainText("só olhando");
  await expect(carlaPanel).toContainText("bia pode digitar neste agente");

  // Bia digita; todos veem o eco do agente.
  await biaPanel.locator(".xterm").click();
  await biaPage.keyboard.type("oi");
  await biaPage.keyboard.press("Enter");
  await expect(carlaPanel.locator(".xterm-rows")).toContainText("recebi: oi");
  await expect(own).toContainText("recebi: oi");

  // Carla continua só assistindo: o que ela digita não chega.
  await carlaPanel.locator(".xterm").click();
  await carlaPage.keyboard.type("nao");
  await carlaPage.keyboard.press("Enter");
  await carlaPage.waitForTimeout(500);
  await expect(own).not.toContainText("recebi: nao");

  // O Esc fecha só a lista, mesmo no instante em que ela aparece: o painel fica, e a pausa não abre.
  const allow = own.getByRole("button", { name: "Permitir uso de IA" });
  await allow.evaluate(
    (button) =>
      new Promise<void>((done) => {
        const appeared = new MutationObserver(() => {
          if (!document.querySelector(".allow-list")) return;
          appeared.disconnect();
          button.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
          done();
        });
        appeared.observe(document.body, { childList: true, subtree: true });
        (button as HTMLElement).click();
      }),
  );
  await expect(own.getByRole("button", { name: "carla", exact: true })).toHaveCount(0);
  await expect(anaPage.locator(".modal")).toHaveCount(0);
  await allow.click();
  await expect(own.getByRole("button", { name: "carla", exact: true, pressed: false })).toBeVisible();
  await anaPage.keyboard.press("Escape");
  await expect(own.getByRole("button", { name: "carla", exact: true })).toHaveCount(0);
  await expect(allow).toBeFocused();
  await expect(anaPage.locator(".modal")).toHaveCount(0);

  // Bia sai da mesa: a faixa some para todos, e bia sai do painel da ana.
  await blur(biaPage);
  await walkTo(biaPage, office.map.spawn, ["y", "x"]);
  await expect(carlaPanel).not.toContainText("pode digitar neste agente");
  await expect(own.getByRole("button", { name: "bia", exact: true })).toHaveCount(0);
  await allow.click();
  await expect(own.getByRole("button", { name: "carla", exact: true, pressed: false })).toBeVisible();
  await expect(own.getByRole("button", { name: "bia", exact: true })).toHaveCount(0);

  // Voltar não devolve a permissão.
  await walkTo(biaPage, deskSpot(office.map, "mesa-1"));
  await expect(biaPanel).toContainText("agente de brinquedo");
  await biaPage.waitForTimeout(500);
  await expect(biaPanel).not.toContainText("Você pode digitar neste agente");
});
