import { expect, test, type Page } from "@playwright/test";
import { startOffice, stays, walkTo, type Office } from "./support/office.js";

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

/** A porta da sala de reunião fica na parede da esquerda (coluna 17, linhas 14–15): pelo corredor até a frente dela, e entra. */
async function enterRoom(page: Page, x = 600) {
  await walkTo(page, { x: 528, y: 470 }, ["x", "y"]);
  await walkTo(page, { x, y: 470 });
}
const leaveRoom = (page: Page) => walkTo(page, { x: 480, y: 470 });

async function openChat(page: Page) {
  const chat = page.getByRole("region", { name: "Chat" });
  if (!(await chat.isVisible())) await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(chat).toBeVisible();
  return chat;
}

test("sala de reunião: só quem está dentro lê o chat e vê a bolha; ao sair, a aba volta ao Escritório (#78)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));
  const carlaPage = await office.login(await office.account("carla"));

  await enterRoom(anaPage);
  await enterRoom(biaPage, 590);

  // 1. Dentro da sala, o chat abre na aba da sala, com o aviso.
  const anaChat = await openChat(anaPage);
  const anaTabs = anaChat.getByRole("group", { name: "Conversas" });
  await expect(anaTabs.getByRole("button", { name: "Sala de reunião", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(anaChat.locator(".chat-sala")).toHaveText("Você está na sala de reunião: só quem está aqui lê.");
  const anaField = anaChat.getByRole("combobox", { name: "Mensagem" });
  await anaField.fill("pauta secreta");
  await anaField.press("Enter");
  await expect(anaChat.locator(".chat-log")).toContainText("pauta secreta");

  // 2. Bia, também dentro, lê e vê a bolha.
  const biaChat = await openChat(biaPage);
  await expect(biaChat.getByRole("group", { name: "Conversas" }).getByRole("button", { name: "Sala de reunião", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(biaChat.locator(".chat-log")).toContainText("pauta secreta");
  await expect.poll(() => bubbleOf(biaPage, "ana")).toBe("pauta secreta");

  // 3. Carla, fora, não lê nem vê a bolha; o painel mostra quem está na reunião.
  const carlaChat = await openChat(carlaPage);
  await expect(carlaChat.getByRole("group", { name: "Conversas" })).toHaveCount(0);
  await stays(() => bubbleOf(carlaPage, "ana"), null, 1_500);
  await carlaPage.locator(".office-online").click();
  await expect(carlaPage.locator(".people-meeting")).toHaveText("Na reunião: ana, bia");

  // 4. Na aba Escritório, de dentro da sala, ana fala com todos: carla recebe (prova que estava ouvindo), sem a pauta.
  await anaTabs.getByRole("button", { name: "Escritório", exact: true }).click();
  await anaField.fill("oi geral");
  await anaField.press("Enter");
  await expect(carlaChat.locator(".chat-log")).toContainText("oi geral");
  await expect(carlaChat.locator(".chat-log")).not.toContainText("pauta secreta");

  // 5. Bia sai da sala: a aba da sala some e o chat fica no Escritório.
  // Com o foco no campo do chat as setas são do campo: fecha o chat para andar, e abre de novo lá fora.
  await biaChat.getByRole("combobox", { name: "Mensagem" }).press("Escape");
  await leaveRoom(biaPage);
  await openChat(biaPage);
  await expect(biaChat.getByRole("button", { name: "Sala de reunião", exact: true })).toHaveCount(0);
  await expect(biaChat.locator(".chat-log")).toContainText("oi geral");
  await expect(biaChat.locator(".chat-log")).not.toContainText("pauta secreta");
});
