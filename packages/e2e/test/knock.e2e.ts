import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { enterMeetingRoom, openTv, positionOf, startOffice, walkTo, walkToMeetingDoor, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = {
  __workforces: { doorScreenPoint(id: string): { x: number; y: number }; hoverTip(): string | null; doors(): { id: string; closed: boolean }[] };
  __wfSounds: { played(): string[]; clear(): void };
};
const doorPoint = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.doorScreenPoint("porta-reuniao"));
const hoverTip = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTip());
const shut = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.doors().find((door) => door.id === "porta-reuniao")!.closed);
const knocks = (page: Page) => page.evaluate(() => (window as unknown as Hook).__wfSounds.played().filter((sound) => sound === "knock").length);
/** A sala vai até o pé da parede do corredor, na soleira da porta. */
const ROOM_BOTTOM = 384;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
type Marks = { __wfNotifications?: { title: string }[] };
const notifications = (app: ElectronApplication) => app.evaluate(() => ((globalThis as unknown as Marks).__wfNotifications ?? []).map((n) => n.title));

test("bater na porta da reunião fechada: quem conduz deixa entrar ou não (#123)", async () => {
  const ana = await office.login(await office.account("ana"), undefined, { WF_E2E_NOTIFICATIONS: "1" });
  const bia = await office.login(await office.account("bia"));
  const caio = await office.login(await office.account("caio"));
  await enterMeetingRoom(ana);
  await openTv(ana);
  await button(ana, "Iniciar reunião").click();
  await button(ana, "Fechar a sala").click();
  await expect.poll(() => shut(bia)).toBe(true);

  // De longe não há botão; o clique na porta leva bia até lá e bate.
  await walkTo(bia, { x: 530, y: 416 }, ["x", "y"]);
  await walkTo(bia, { x: 850, y: 420 }, ["x"]);
  await expect(button(bia, "Bater na porta")).toHaveCount(0);
  const door = await doorPoint(bia);
  await bia.mouse.move(door.x, door.y);
  await expect.poll(() => hoverTip(bia)).toBe("Bater na porta");
  await bia.mouse.click(door.x, door.y);
  const request = ana.locator(".meeting-invite", { hasText: "bia está batendo na porta" });
  await expect(request).toBeVisible({ timeout: 15_000 });
  await expect(bia.getByText("Você bateu na porta")).toBeVisible();
  await expect.poll(() => knocks(bia)).toBe(1);
  // Fora de foco, ana recebe a notificação no lugar do som.
  const anaHeard = async () => (await knocks(ana)) + (await notifications(office.appFor(ana))).filter((title) => title === "bia está batendo na porta").length;
  await expect.poll(anaHeard).toBe(1);

  await button(ana, "Deixar entrar: bia").click();
  await expect(request).toHaveCount(0);
  await expect(bia.locator(".meeting-invite")).toContainText("ana deixou você entrar");
  await button(bia, "Entrar").click();
  await expect(bia.locator(".meeting-invite")).toHaveCount(0);
  await expect.poll(async () => (await positionOf(bia, "bia"))!.y, { timeout: 15_000 }).toBeLessThan(ROOM_BOTTOM);

  // Caio bate pelo botão. Bia, na sala, ouve, mas não responde; ana não abre.
  await walkToMeetingDoor(caio);
  await walkTo(caio, { x: 992, y: 398 }, ["y"]);
  await button(caio, "Bater na porta").click();
  await expect(caio.getByText("Você bateu na porta")).toBeVisible();
  await expect.poll(() => knocks(bia)).toBe(2);
  await expect(bia.getByText("caio está batendo na porta")).toHaveCount(0);
  await button(ana, "Agora não: caio").click();
  await expect(caio.locator(".wf-aviso")).toHaveText("ana não pode abrir agora.");
  await expect(button(caio, "Bater na porta")).toBeVisible();
  await button(caio, "Bater na porta").click();
  await expect(caio.locator(".wf-aviso")).toHaveText("Espere um pouco para bater de novo.");
  await expect.poll(() => shut(caio)).toBe(true);
});
