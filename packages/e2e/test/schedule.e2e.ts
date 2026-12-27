import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { enterMeetingRoom, leaveMeetingRoom, openTv, startOffice, walkToMeetingDoor, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice({ admins: ["caio"] });
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = {
  __workforces: { positionOf(name: string): { x: number; y: number }; doors(): { id: string; closed: boolean }[] };
  __wfSounds: { played(): string[]; clear(): void };
};
type Marks = { __wfNotifications?: { title: string }[] };
const placeOf = (page: Page, name: string) => page.evaluate((who) => (window as unknown as Hook).__workforces.positionOf(who), name);
const door = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.doors().find((one) => one.id === "porta-reuniao"));
const sounds = (page: Page) => page.evaluate(() => (window as unknown as Hook).__wfSounds.played());
const clearSounds = (page: Page) => page.evaluate(() => (window as unknown as Hook).__wfSounds.clear());
const notifications = (app: ElectronApplication) => app.evaluate(() => ((globalThis as unknown as Marks).__wfNotifications ?? []).map((n) => n.title));
const bar = (page: Page) => page.getByRole("group", { name: "Reunião", exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const ROOM_BOTTOM = 384;

async function openSchedule(page: Page): Promise<void> {
  await button(page, "Escritório").click();
  await button(page, "Reuniões").click();
  await expect(page.getByRole("dialog", { name: "Reuniões" })).toBeVisible();
}

function localDayTime(ms: number): { day: string; time: string } {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

test("reunião marcada: marcar, avisos soon e now, ir para a sala, entrada automática e privacidade (#124)", async () => {
  const ana = await office.login(await office.account("ana"), undefined, { WF_E2E_NOTIFICATIONS: "1" });
  const bia = await office.login(await office.account("bia"));
  const caio = await office.login(await office.account("caio"));

  // Ana abre Reuniões, entra no formulário e digita um assunto com letras WASD sem mover o boneco nem abrir o chat.
  const anaStart = await placeOf(ana, "ana");
  await openSchedule(ana);
  await button(ana, "Marcar reunião").click();
  const formDialog = ana.getByRole("dialog", { name: "Marcar reunião" });
  await expect(formDialog).toBeVisible();
  await expect(formDialog.locator(".schedule-tz")).not.toBeEmpty();

  const subject = formDialog.getByLabel("Assunto");
  await subject.fill("");
  await subject.type("Alinhamento da semana");
  expect(await placeOf(ana, "ana")).toEqual(anaStart);
  await expect(ana.locator(".chat-panel")).toHaveCount(0);

  // Seleciona bia como convidada e usa o horário inicial útil do formulário.
  await formDialog.getByLabel("bia").check();
  await formDialog.getByRole("button", { name: "Marcar reunião", exact: true }).click();
  const anaList = ana.getByRole("dialog", { name: "Reuniões" });
  await expect(anaList).toContainText("Alinhamento da semana");
  await expect(anaList).toContainText("bia");
  await ana.keyboard.press("Escape");
  await expect(anaList).toHaveCount(0);

  // Bia vê o assunto e quem marcou na lista dela.
  await openSchedule(bia);
  const biaList = bia.getByRole("dialog", { name: "Reuniões" });
  await expect(biaList).toContainText("Alinhamento da semana");
  await expect(biaList).toContainText("Marcada por ana");
  await bia.keyboard.press("Escape");

  // Caio (não convidado) vê apenas "Sala ocupada", sem assunto nem nomes.
  await openSchedule(caio);
  const caioList = caio.getByRole("dialog", { name: "Reuniões" });
  await expect(caioList).toContainText("Sala ocupada");
  await expect(caioList).not.toContainText("Alinhamento da semana");
  await expect(caioList).not.toContainText("ana");
  await expect(caioList).not.toContainText("bia");
  await caio.keyboard.press("Escape");

  // Adianta starts_at no banco para daqui a ~3 min: gera lembrete "soon" com minutos reais.
  expect(office.shiftScheduledMeeting("Alinhamento da semana", Date.now() + 2 * 60_000 + 45_000)).toBe(1);
  const biaAlert = bia.locator(".schedule-alert");
  await expect(biaAlert).toHaveCount(1, { timeout: 10_000 });
  await expect(biaAlert).toContainText("Alinhamento da semana começa em 3 minutos");

  // Adianta starts_at para agora: "soon" vira "now" sem duplicar o aviso.
  expect(office.shiftScheduledMeeting("Alinhamento da semana", Date.now() - 1_000)).toBe(1);
  await expect(biaAlert).toContainText("Alinhamento da semana começou", { timeout: 10_000 });
  await expect(biaAlert).toHaveCount(1);

  // Ana entra na sala: a reunião começa sozinha, e ana fecha a porta.
  await enterMeetingRoom(ana);
  await openTv(ana);
  await expect(bar(ana)).toContainText("Sua reunião", { timeout: 10_000 });
  await button(ana, "Fechar a sala").click();
  await expect.poll(() => door(caio)).toMatchObject({ closed: true });

  // Bia clica em "Ir para a sala": anda até a sala, entra com o convite pronto e o aviso some.
  await biaAlert.getByRole("button", { name: "Ir para a sala", exact: true }).click();
  await expect(biaAlert).toHaveCount(0);
  await expect.poll(async () => (await placeOf(bia, "bia")).y, { timeout: 15_000 }).toBeLessThan(ROOM_BOTTOM);
  await openTv(bia);
  await expect(bar(bia)).toContainText("Reunião de ana");

  // Caio (dono, mas não convidado) é barrado na porta fechada.
  await walkToMeetingDoor(caio);
  await caio.keyboard.down("ArrowUp");
  await expect(caio.locator(".meeting-bar", { hasText: "A reunião de ana está fechada." })).toBeVisible();
  await caio.keyboard.up("ArrowUp");
  expect((await placeOf(caio, "caio")).y).toBeGreaterThan(ROOM_BOTTOM);

  // Encerra a reunião e limpa a sala; quando a reunião marcada acaba, ela some com a janela aberta.
  await button(ana, "Encerrar").click();
  await expect.poll(() => door(caio)).toMatchObject({ closed: false });
  await leaveMeetingRoom(ana);
  await leaveMeetingRoom(bia);

  // Ajusta o fim de "Alinhamento da semana" para daqui a 3 s e abre a janela: ela aparece e some ao vivo quando termina.
  expect(office.shiftScheduledMeeting("Alinhamento da semana", Date.now() - 30 * 60_000 + 3_000)).toBe(1);
  await openSchedule(ana);
  await expect(ana.getByRole("dialog", { name: "Reuniões" })).toContainText("Alinhamento da semana");
  await expect(ana.getByRole("dialog", { name: "Reuniões" })).not.toContainText("Alinhamento da semana", { timeout: 10_000 });

  // Conflito de horário, "Não vou", e dono cancelando com confirmação inline na própria janela.
  const slot1 = localDayTime(Date.now() + 2 * 3_600_000);
  await button(ana, "Marcar reunião").click();
  const form1 = ana.getByRole("dialog", { name: "Marcar reunião" });
  await form1.getByLabel("Assunto").fill("Revisão técnica");
  await form1.getByLabel("Dia").fill(slot1.day);
  await form1.getByLabel("Hora").fill(slot1.time);
  await form1.getByLabel("bia").check();
  await form1.getByRole("button", { name: "Marcar reunião", exact: true }).click();
  await expect(ana.getByRole("dialog", { name: "Reuniões" })).toContainText("Revisão técnica");

  // Tenta marcar outra no mesmo horário: erro claro mantendo tudo que foi preenchido.
  await button(ana, "Marcar reunião").click();
  const formClash = ana.getByRole("dialog", { name: "Marcar reunião" });
  await formClash.getByLabel("Assunto").fill("Conflito");
  await formClash.getByLabel("Dia").fill(slot1.day);
  await formClash.getByLabel("Hora").fill(slot1.time);
  await formClash.getByRole("button", { name: "Marcar reunião", exact: true }).click();
  await expect(formClash.locator(".schedule-error")).toContainText("A sala já está ocupada das");
  await expect(formClash.getByLabel("Assunto")).toHaveValue("Conflito");
  await ana.keyboard.press("Escape"); // volta à lista
  await expect(ana.getByRole("dialog", { name: "Reuniões" })).toBeVisible();

  // Bia recusa pela lista; ana vê que bia não vai.
  await openSchedule(bia);
  await bia.getByRole("button", { name: "Não vou à reunião: Revisão técnica", exact: true }).click();
  await expect(bia.getByRole("dialog", { name: "Reuniões" })).toContainText("Você marcou que não vai");
  await expect(ana.getByRole("dialog", { name: "Reuniões" })).toContainText("bia (não vai)");
  await bia.keyboard.press("Escape");

  // Caio (dono) cancela "Sala ocupada" com confirmação na própria janela.
  await openSchedule(caio);
  await caio.getByRole("button", { name: "Cancelar reunião: Sala ocupada", exact: true }).click();
  await expect(caio.getByRole("group", { name: "Cancelar esta reunião?" })).toBeVisible();
  await caio.getByRole("button", { name: "Sim, cancelar", exact: true }).click();
  await expect(ana.getByText("caio cancelou Revisão técnica")).toBeVisible();
  await expect(caio.getByRole("dialog", { name: "Reuniões" })).not.toContainText("Sala ocupada");
  await expect(ana.getByRole("dialog", { name: "Reuniões" })).not.toContainText("Revisão técnica");
  await caio.keyboard.press("Escape");
  await ana.keyboard.press("Escape");

  // Modo Ocupado (silêncio total; aviso volta ao sair se não acabou) + outra reunião na sala + notificação com assunto.
  await button(bia, "Escritório").click();
  await button(bia, "Disponível").click();
  await expect(bia.getByRole("button", { name: "Voltar para Disponível", exact: true })).toBeVisible();
  await clearSounds(bia);

  // Caio inicia uma reunião na sala antes do horário de ana.
  await enterMeetingRoom(caio);
  await openTv(caio);
  await button(caio, "Iniciar reunião").click();
  await expect(bar(caio)).toContainText("Sua reunião");

  const slot2 = localDayTime(Date.now() + 4 * 3_600_000);
  await openSchedule(ana);
  await button(ana, "Marcar reunião").click();
  const form2 = ana.getByRole("dialog", { name: "Marcar reunião" });
  await form2.getByLabel("Assunto").fill("Sync urgente");
  await form2.getByLabel("Dia").fill(slot2.day);
  await form2.getByLabel("Hora").fill(slot2.time);
  await form2.getByLabel("bia").check();
  await form2.getByRole("button", { name: "Marcar reunião", exact: true }).click();
  await expect(ana.getByRole("dialog", { name: "Reuniões" })).toContainText("Sync urgente");
  await ana.keyboard.press("Escape");

  // Esconde a janela de ana para confirmar a notificação do sistema com o assunto.
  await office.setWindowShown(ana, false);
  expect(office.shiftScheduledMeeting("Sync urgente", Date.now() - 1_000)).toBe(1);
  await expect.poll(() => notifications(office.appFor(ana)), { timeout: 10_000 }).toContain("Sync urgente começou");
  await office.setWindowShown(ana, true);

  // Ana vê o aviso dizendo que a reunião de caio ainda está na sala (decisão 10).
  await expect(ana.locator(".schedule-alert")).toContainText("Sync urgente começou, mas a reunião de caio ainda está na sala");
  // Fechar o aviso sem recusar tira o aviso da tela.
  await ana.locator(".schedule-alert").getByRole("button", { name: "Fechar aviso", exact: true }).click();
  await expect(ana.locator(".schedule-alert")).toHaveCount(0);

  // Bia estava em Ocupado: nenhum aviso visível nem som; ao voltar, o aviso aparece com "Ir para a sala".
  await expect(bia.locator(".schedule-alert")).toHaveCount(0);
  expect((await sounds(bia)).filter((s) => s === "bloop")).toEqual([]);
  await button(bia, "Voltar para Disponível").click();
  await expect(bia.locator(".schedule-alert")).toContainText("Sync urgente começou");
  await expect(bia.locator(".schedule-alert").getByRole("button", { name: "Ir para a sala", exact: true })).toBeVisible();
});
