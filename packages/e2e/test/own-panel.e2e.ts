import { expect, test } from "@playwright/test";
import type { Point } from "@workforces/protocol";
import { deskSpot, startOffice, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

// O app acha o agente pelo canal local, como faria com um que ele mesmo abriu: o harness e o app rodam com o mesmo
// usuário e listam a mesma pasta de canais. A digitação vai pelo canal, sem passar pelo escritório.
test("o dono vê o próprio agente em Meus agentes e digita nele pelo app", async () => {
  const bia = await office.account("bia");
  const page = await office.login(bia);
  await office.startAgent(bia);
  await page.getByRole("button", { name: "Meus agentes" }).click();
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await expect(panel).toContainText("agente de brinquedo");
  await expect(panel).toContainText("token de teste: ••••");
  await panel.locator(".xterm").click();
  await page.keyboard.type("oi");
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("recebi: oi");
});

interface DeskHook {
  myDeskId(): string | null;
  deskScreenPoint(deskId: string): Point | null;
}

// O escritório é dividido entre os testes, e a mesa de cada um depende de quem entrou antes: o id vem do gancho da cena.
test("clicar na própria mesa abre Meus agentes", async () => {
  const caio = await office.account("caio");
  const page = await office.login(caio);
  await office.startAgent(caio);
  const deskId = await page.evaluate(() => (window as unknown as { __workforces: DeskHook }).__workforces.myDeskId());
  expect(deskId).not.toBeNull();
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const pointOf = () => page.evaluate((id) => (window as unknown as { __workforces: DeskHook }).__workforces.deskScreenPoint(id), deskId!);
  let point = await pointOf();
  // Longe da tela (a câmera segue o avatar), anda até a mesa antes; os cantos têm a pilha e o chat por cima do mapa.
  const onScreen = (p: Point | null) => p !== null && p.x > 120 && p.x < viewport.width - 120 && p.y > 120 && p.y < viewport.height - 120;
  if (!onScreen(point)) {
    await walkTo(page, deskSpot(office.map, deskId!));
    point = await pointOf();
  }
  expect(onScreen(point)).toBe(true);
  await page.mouse.click(point!.x, point!.y);
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await expect(panel).toContainText("agente de brinquedo");
});
