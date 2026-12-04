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
  deskScreenZone(deskId: string): { x0: number; y0: number; x1: number; y1: number } | null;
}

// O escritório é dividido entre os testes, e a mesa de cada um depende de quem entrou antes: o id vem do gancho da cena.
test("clicar na própria mesa abre Meus agentes", async () => {
  const caio = await office.account("caio");
  const page = await office.login(caio);
  await office.startAgent(caio);
  const deskId = await page.evaluate(() => (window as unknown as { __workforces: DeskHook }).__workforces.myDeskId());
  expect(deskId).not.toBeNull();
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  // Longe dos cantos: ali ficam a pilha de botões, o chat e os avisos do alto, por cima do mapa.
  const MARGIN = 120;
  const zoneOf = () => page.evaluate((id) => (window as unknown as { __workforces: DeskHook }).__workforces.deskScreenZone(id), deskId!);
  /** O ponto da zona da mesa mais perto do centro da tela, se ele cair longe dos cantos; senão null. */
  const target = (zone: { x0: number; y0: number; x1: number; y1: number } | null): Point | null => {
    if (!zone) return null;
    const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
    const point = { x: clamp(viewport.width / 2, zone.x0 + 4, zone.x1 - 4), y: clamp(viewport.height / 2, zone.y0 + 4, zone.y1 - 4) };
    const free = point.x > MARGIN && point.x < viewport.width - MARGIN && point.y > MARGIN && point.y < viewport.height - MARGIN;
    return free ? point : null;
  };
  let point = target(await zoneOf());
  if (point === null) {
    // A câmera segue o avatar: andando até a mesa, ela entra no meio da tela.
    await walkTo(page, deskSpot(office.map, deskId!));
    point = target(await zoneOf());
  }
  expect(point, "a mesa ficou perto da borda mesmo depois de andar até ela").not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await expect(panel).toContainText("agente de brinquedo");
});
