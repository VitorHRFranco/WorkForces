import { expect, test } from "@playwright/test";
import { FAKE_TOKEN, deskSpot, startOffice, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

test("A visita a mesa de B: vê o terminal com o token mascarado, conversa no chat, respeita a mesa fechada e sai da zona", async () => {
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  // Quem aparece primeiro fica com a primeira mesa livre: ana na mesa-1, bia na mesa-2.
  const anaPage = await office.login(ana);
  const biaPage = await office.login(bia);
  await office.startAgent(bia);

  // No painel de pessoas, o nome acessível da linha é o que se vê, mais o status; "Ir até" vai como descrição (#67).
  await anaPage.locator(".office-online").click();
  const biaRow = anaPage.getByRole("button", { name: "bia 1 agente Disponível" });
  await expect(biaRow).toBeVisible();
  await expect(biaRow).toHaveAccessibleDescription("Ir até bia");
  await anaPage.locator(".office-online").click();

  const panel = anaPage.getByRole("region", { name: "Terminal da mesa" });
  const screen = panel.locator(".xterm-rows");
  await walkTo(anaPage, deskSpot(office.map, "mesa-2"));
  await expect(panel).toBeVisible();
  await expect(screen).toContainText("agente de brinquedo");
  await expect(screen).toContainText("token de teste: ••••");
  await expect(screen).not.toContainText("E2Etokendebrinquedo");
  expect(await screen.textContent()).not.toContain(FAKE_TOKEN);
  // Nem pela rede: o que chega ao app já vem mascarado da ponte.
  const toAna = async () => office.messagesFor(anaPage);
  expect((await toAna()).some((message) => message.includes("token de teste"))).toBe(true);
  expect((await toAna()).some((message) => message.includes("E2Etokendebrinquedo"))).toBe(false);

  const anaChat = anaPage.getByRole("region", { name: "Chat" });
  const biaChat = biaPage.getByRole("region", { name: "Chat" });
  // Com o chat fechado e o menu "Chamar agente" aberto pelo mouse, o Enter abre o chat (o foco saiu do botão) e fecha o menu.
  await anaPage.getByRole("button", { name: "Chamar agente" }).click();
  await expect(anaPage.getByRole("button", { name: "Claude", exact: true })).toBeVisible();
  await anaPage.keyboard.press("Enter");
  await expect(anaChat).toBeVisible();
  await expect(anaPage.getByRole("combobox", { name: "Mensagem" })).toBeFocused();
  await expect(anaPage.getByRole("button", { name: "Claude", exact: true })).toBeHidden();
  await anaPage.getByRole("combobox", { name: "Mensagem" }).press("Escape");
  await expect(anaChat).toBeHidden();
  // Digitar logo depois do Enter não perde letras: o foco chega ao campo antes da próxima tecla.
  await anaPage.keyboard.press("Enter");
  await anaPage.keyboard.type("oi, bia! vi seu agente");
  await expect(anaPage.getByRole("combobox", { name: "Mensagem" })).toHaveValue("oi, bia! vi seu agente");
  await anaPage.getByRole("combobox", { name: "Mensagem" }).press("Enter");
  await biaPage.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(biaChat).toContainText("oi, bia! vi seu agente");
  await biaPage.getByRole("combobox", { name: "Mensagem" }).fill("oi, ana!");
  await biaPage.getByRole("combobox", { name: "Mensagem" }).press("Enter");
  await expect(anaChat).toContainText("oi, ana!");
  // Esc fecha o chat de bia: a captura mostra a pilha e o chat fechado.
  await biaPage.getByRole("combobox", { name: "Mensagem" }).press("Escape");
  await expect(biaChat).toBeHidden();
  // A tela de bia (no ponto de entrada, fora das mesas, sem painel) mostra as duas: ela e ana parada na mesa-2. O CI guarda
  // a captura (artefato "escritorio") para comparar a arte com a de antes.
  await biaPage.screenshot({ path: "test-results/escritorio.png" });

  // Mesa fechada: o painel some para quem visita, e volta quando a dona abre.
  await biaPage.getByRole("button", { name: "Escritório", exact: true }).click();
  await biaPage.getByRole("button", { name: "Mesa: aberta" }).click();
  await expect(panel).toBeHidden();
  await expect.poll(async () => (await toAna()).some((message) => message.includes('"desk-closed"'))).toBe(true);
  await expect(biaPage.getByRole("button", { name: "Mesa: fechada" })).toBeVisible();
  await biaPage.getByRole("button", { name: "Mesa: fechada" }).click();
  await expect(panel).toBeVisible();
  await expect(screen).toContainText("token de teste: ••••");

  // Saindo da zona, o painel fecha.
  await anaPage.getByRole("combobox", { name: "Mensagem" }).press("Escape"); // Esc devolve as setas ao jogo
  await walkTo(anaPage, office.map.spawn, ["y", "x"]);
  await expect(panel).toBeHidden();
});
