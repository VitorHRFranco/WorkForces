import { expect, test, type Page } from "@playwright/test";
import { startOffice, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice({ admins: ["caio"] });
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { positionOf(name: string): { x: number; y: number }; doors(): { id: string; open: boolean; closed: boolean }[] } };
const placeOf = (page: Page, name: string) => page.evaluate((who) => (window as unknown as Hook).__workforces.positionOf(who), name);
const door = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.doors().find((one) => one.id === "porta-reuniao"));
const bar = (page: Page) => page.getByRole("group", { name: "Reunião", exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** A sala começa na face de fora da parede. */
const ROOM_LEFT = 544;

test("reunião fechada: quem foi convidado entra, quem não foi para na porta (#122)", async () => {
  const ana = await office.login(await office.account("ana"));
  const bia = await office.login(await office.account("bia"));
  const caio = await office.login(await office.account("caio"));

  await expect(button(ana, "Iniciar reunião")).toHaveCount(0);
  await walkTo(ana, { x: 528, y: 470 }, ["x", "y"]);
  await walkTo(ana, { x: 600, y: 470 });
  await button(ana, "Iniciar reunião").click();
  await expect(bar(ana)).toContainText("Sua reunião");

  await button(ana, "Convidar").click();
  await button(ana, "Convidar bia para a reunião").click();
  await expect(ana.getByRole("dialog", { name: "Quem você quer convidar?" })).toContainText("Convite enviado");
  await button(ana, "Fechar a sala").click();
  await expect(bar(ana)).toContainText("fechada");
  await expect.poll(() => door(caio)).toMatchObject({ closed: true });

  // Caio é o dono do escritório, mas sem convite também para na porta.
  await walkTo(caio, { x: 528, y: 490 }, ["x", "y"]);
  await caio.keyboard.down("ArrowRight");
  await expect(caio.locator(".wf-aviso", { hasText: "A reunião de ana está fechada." })).toBeVisible();
  await caio.keyboard.up("ArrowRight");
  expect((await placeOf(caio, "caio")).x).toBeLessThan(ROOM_LEFT);

  // Bia vai pelo convite, passa pela porta e vê de quem é a reunião.
  const invite = bia.locator(".meeting-invite");
  await expect(invite).toContainText("ana convidou você para uma reunião");
  await invite.getByRole("button", { name: "Ir para a sala" }).click();
  await expect(bar(bia)).toContainText("Reunião de ana", { timeout: 15_000 });
  await expect(invite).toHaveCount(0);
  await expect(button(bia, "Encerrar")).toHaveCount(0);

  // O dono pode encerrar a reunião dos outros; ela acaba para todos, e ana inicia e encerra outra pela barra.
  await caio.locator(".office-online").click();
  await button(caio, "Encerrar a reunião de ana").click();
  await expect(bar(bia)).toHaveCount(0);
  await expect(button(caio, "Encerrar a reunião de ana")).toHaveCount(0);
  await caio.keyboard.press("Escape");
  await button(ana, "Iniciar reunião").click();
  await button(ana, "Fechar a sala").click();
  await expect.poll(() => door(caio)).toMatchObject({ closed: true });
  await button(ana, "Encerrar").click();

  // Encerrada, a sala abre e Caio entra.
  await expect.poll(() => door(caio)).toMatchObject({ closed: false });
  await walkTo(caio, { x: 600, y: 490 });
  await expect(button(caio, "Iniciar reunião")).toBeVisible();
});
