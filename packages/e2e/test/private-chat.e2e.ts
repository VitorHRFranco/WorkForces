import { expect, test, type Page } from "@playwright/test";
import { startOffice, stays, type Office } from "./support/office.js";

let office: Office;
test.beforeEach(async () => {
  office = await startOffice();
});
test.afterEach(async () => {
  await office?.stop();
});

type Hook = { __workforces: { bubbleOf(name: string): string | null } };
const bubbleOf = (page: Page, name: string) =>
  page.evaluate((who) => (window as unknown as Hook).__workforces.bubbleOf(who), name);

async function openPeople(page: Page) {
  const panel = page.getByRole("dialog", { name: "Quem está aqui" });
  if (!(await panel.isVisible())) await page.locator(".office-online").click();
  await expect(panel).toBeVisible();
  return panel;
}

test("mensagem privada: envio pelo painel, aviso e selo no destinatário, isolamento e sem bolha (#76)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));
  const carlaPage = await office.login(await office.account("carla"));

  // 1. Ana abre o painel, clica em "Mensagem para bia", escreve "segredo" e envia.
  const anaPanel = await openPeople(anaPage);
  await anaPanel.getByRole("button", { name: "Mensagem para bia" }).click();

  const anaChat = anaPage.getByRole("region", { name: "Chat" });
  await expect(anaChat).toBeVisible();
  const anaTabs = anaChat.getByRole("group", { name: "Conversas" });
  await expect(anaTabs.getByRole("button", { name: "bia", exact: true })).toHaveAttribute("aria-pressed", "true");

  const anaField = anaChat.getByRole("combobox", { name: "Mensagem" });
  await anaField.fill("segredo");
  await anaField.press("Enter");
  await expect(anaChat.locator(".chat-log")).toContainText("segredo");

  // 2. Bia vê o aviso, abre o chat, vê a aba "ana" com o selo de não lida, clica e lê "segredo".
  await expect(biaPage.getByRole("status").filter({ hasText: "ana mandou uma mensagem privada" })).toBeVisible();
  await biaPage.getByRole("button", { name: "Chat", exact: true }).click();

  const biaChat = biaPage.getByRole("region", { name: "Chat" });
  const biaTabs = biaChat.getByRole("group", { name: "Conversas" });
  const anaTabInBia = biaTabs.getByRole("button", { name: /^ana\b/ });
  await expect(anaTabInBia).toBeVisible();
  await expect(anaTabInBia.locator(".chat-tab-selo")).toHaveText("1");
  await anaTabInBia.click();
  await expect(biaTabs.getByRole("button", { name: "ana", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(biaChat.locator(".chat-log")).toContainText("segredo");
  await stays(() => bubbleOf(biaPage, "ana"), null, 2_000);
  await stays(() => bubbleOf(anaPage, "ana"), null, 2_000);

  // 3. Carla não vê "segredo" no chat, não tem grupo "Conversas" e não vê bolha de "segredo" sobre ana.
  await carlaPage.getByRole("button", { name: "Chat", exact: true }).click();
  const carlaChat = carlaPage.getByRole("region", { name: "Chat" });
  await expect(carlaChat).toBeVisible();
  await expect(carlaChat.getByRole("group", { name: "Conversas" })).toHaveCount(0);
  await expect(carlaChat.locator(".chat-log")).not.toContainText("segredo");
  await stays(() => bubbleOf(carlaPage, "ana"), null, 2_000);

  // 4. Uma mensagem geral de ana chega a carla (e gera bolha), provando que carla estava recebendo.
  // Um rascunho por aba: o que ana deixou escrito para bia não aparece no campo do Escritório.
  await anaField.fill("rascunho só para bia");
  await anaTabs.getByRole("button", { name: "Escritório", exact: true }).click();
  await expect(anaTabs.getByRole("button", { name: "Escritório", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(anaField).toHaveValue("");
  await anaField.fill("oi geral");
  await anaField.press("Enter");

  await expect(carlaChat.locator(".chat-log")).toContainText("oi geral");
  await expect(carlaChat.locator(".chat-log")).not.toContainText("segredo");
  await expect(carlaChat.getByRole("group", { name: "Conversas" })).toHaveCount(0);
  await expect.poll(() => bubbleOf(carlaPage, "ana")).toBe("oi geral");
});

test("mensagem privada: quando a pessoa sai do escritório, o histórico fica, o campo desabilita e volta quando ela entra (#76)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const bia = await office.account("bia");
  const biaPage = await office.login(bia);

  const anaPanel = await openPeople(anaPage);
  await anaPanel.getByRole("button", { name: "Mensagem para bia" }).click();

  const anaChat = anaPage.getByRole("region", { name: "Chat" });
  const anaField = anaChat.getByRole("combobox", { name: "Mensagem" });
  await anaField.fill("antes de sair");
  await anaField.press("Enter");
  await expect(anaChat.locator(".chat-log")).toContainText("antes de sair");

  // Bia sai do escritório.
  await office.closeApp(office.appFor(biaPage));

  await expect(anaField).toHaveAttribute("aria-disabled", "true");
  await expect(anaField).not.toBeEditable();
  await expect(anaChat.locator(".chat-fora")).toHaveText("bia saiu do escritório");
  await expect(anaField).toHaveAttribute("placeholder", "bia saiu do escritório");
  await expect(anaChat.locator(".chat-log")).toContainText("antes de sair");

  // Bia volta ao escritório: o campo volta a ficar habilitado e o histórico continua.
  await office.login(bia);

  await expect(anaField).toBeEditable();
  await expect(anaField).not.toHaveAttribute("aria-disabled", "true");
  await expect(anaField).toHaveAttribute("placeholder", "Escreva e aperte Enter · Esc fecha");
  await expect(anaChat.locator(".chat-log")).toContainText("antes de sair");
});

test("aba privada: sem reações nem digitando, selo no post-it e aba fechada volta (#76)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));

  // 1. Na aba privada de bia, o grupo de reações não aparece; digitando ali não envia playerTyping para bia.
  const anaPanel = await openPeople(anaPage);
  await anaPanel.getByRole("button", { name: "Mensagem para bia" }).click();

  const anaChat = anaPage.getByRole("region", { name: "Chat" });
  await expect(anaChat).toBeVisible();
  const anaTabs = anaChat.getByRole("group", { name: "Conversas" });
  await expect(anaTabs.getByRole("button", { name: "bia", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(anaChat.getByRole("group", { name: "Reações" })).toHaveCount(0);

  const anaField = anaChat.getByRole("combobox", { name: "Mensagem" });
  await anaField.fill("rascunho privado");
  await stays(async () => (await office.messagesFor(biaPage)).some((m) => m.includes('"playerTyping"')), false, 1_500);

  // Na aba "Escritório", o grupo de reações aparece.
  await anaTabs.getByRole("button", { name: "Escritório", exact: true }).click();
  await expect(anaChat.getByRole("group", { name: "Reações" })).toBeVisible();

  // 2. Ana fecha o chat; bia manda uma privada; o post-it do chat mostra o selo de 1 não lida.
  await anaChat.getByRole("button", { name: "Fechar o chat" }).click();
  await expect(anaChat).toBeHidden();

  const biaPanel = await openPeople(biaPage);
  await biaPanel.getByRole("button", { name: "Mensagem para ana" }).click();
  const biaChat = biaPage.getByRole("region", { name: "Chat" });
  const biaField = biaChat.getByRole("combobox", { name: "Mensagem" });
  await biaField.fill("primeira privada");
  await biaField.press("Enter");

  await expect(anaPage.locator(".chat-corner").getByRole("status", { name: "1 mensagem nova" })).toBeVisible();

  // 3. Ana abre o chat e fecha a aba "bia"; nova privada de bia faz a aba voltar.
  await anaPage.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(anaChat).toBeVisible();
  await anaTabs.getByRole("button", { name: "Fechar a conversa com bia" }).click();
  await expect(anaTabs).toHaveCount(0);

  await biaField.fill("segunda privada");
  await biaField.press("Enter");

  await expect(anaTabs.getByRole("button", { name: /^bia\b/ })).toBeVisible();
});
