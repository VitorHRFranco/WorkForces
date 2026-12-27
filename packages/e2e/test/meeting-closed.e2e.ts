import { expect, test, type Page } from "@playwright/test";
import { enterMeetingRoom, openTv, startOffice, walkTo, walkToMeetingDoor, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice({ admins: ["caio"] });
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { positionOf(name: string): { x: number; y: number }; doors(): { id: string; open: boolean; closed: boolean }[]; tvs(): { shows: string }[] } };
const placeOf = (page: Page, name: string) => page.evaluate((who) => (window as unknown as Hook).__workforces.positionOf(who), name);
const door = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.doors().find((one) => one.id === "porta-reuniao"));
/** O que a TV da sala mostra: "tv" é apagada. */
const tv = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.tvs()[0]!.shows);
const bar = (page: Page) => page.getByRole("group", { name: "Reunião", exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** A sala vai até o pé da parede do corredor, na soleira da porta. */
const ROOM_BOTTOM = 384;

test("reunião fechada: quem foi convidado entra, quem não foi para na porta (#122)", async () => {
  const ana = await office.login(await office.account("ana"));
  const bia = await office.login(await office.account("bia"));
  const caio = await office.login(await office.account("caio"));

  await expect(button(ana, "Iniciar reunião")).toHaveCount(0);
  await enterMeetingRoom(ana);
  expect(await tv(caio)).toBe("tv");
  await openTv(ana);
  await button(ana, "Iniciar reunião").click();
  await expect(bar(ana)).toContainText("Sua reunião");
  // A TV liga para todos, também para quem está longe dela.
  for (const page of [ana, bia, caio]) await expect.poll(() => tv(page)).toMatch(/^tv-\d$/);

  await button(ana, "Convidar").click();
  await button(ana, "Convidar bia para a reunião").click();
  await expect(ana.getByRole("group", { name: "Quem você quer convidar?" })).toContainText("Convite enviado");
  await button(ana, "Fechar a sala").click();
  await expect(bar(ana)).toContainText("fechada");
  await expect.poll(() => door(caio)).toMatchObject({ closed: true });

  // Caio é o dono do escritório, mas sem convite também para na porta.
  await walkToMeetingDoor(caio);
  await caio.keyboard.down("ArrowUp");
  await expect(caio.locator(".meeting-bar", { hasText: "A reunião de ana está fechada." })).toBeVisible();
  await caio.keyboard.up("ArrowUp");
  expect((await placeOf(caio, "caio")).y).toBeGreaterThan(ROOM_BOTTOM);

  // Bia vai pelo convite, passa pela porta e vê de quem é a reunião.
  const invite = bia.locator(".meeting-invite");
  await expect(invite).toContainText("ana convidou você para uma reunião");
  await invite.getByRole("button", { name: "Ir para a sala" }).click();
  await expect(invite).toHaveCount(0);
  await expect.poll(async () => (await placeOf(bia, "bia")).y, { timeout: 15_000 }).toBeLessThan(ROOM_BOTTOM);
  await openTv(bia);
  await expect(bar(bia)).toContainText("Reunião de ana");
  await expect(button(bia, "Encerrar")).toHaveCount(0);

  // O dono pode encerrar a reunião dos outros; ela acaba para todos, e ana inicia e encerra outra pela TV.
  await caio.locator(".office-online").click();
  await button(caio, "Encerrar a reunião de ana").click();
  await expect(button(bia, "Iniciar reunião")).toBeVisible();
  for (const page of [ana, bia, caio]) await expect.poll(() => tv(page)).toBe("tv");
  await expect(button(caio, "Encerrar a reunião de ana")).toHaveCount(0);
  await caio.keyboard.press("Escape");
  await button(ana, "Iniciar reunião").click();
  await button(ana, "Fechar a sala").click();
  await expect.poll(() => door(caio)).toMatchObject({ closed: true });
  await button(ana, "Encerrar").click();

  // Encerrada, a sala abre e Caio entra.
  await expect.poll(() => door(caio)).toMatchObject({ closed: false });
  await walkTo(caio, { x: 992, y: 416 }, ["y"]);
  await enterMeetingRoom(caio);
  await openTv(caio);
  await expect(button(caio, "Iniciar reunião")).toBeVisible();
});
