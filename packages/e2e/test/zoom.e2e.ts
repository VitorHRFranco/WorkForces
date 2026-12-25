import { expect, test, type Page } from "@playwright/test";
import { enterMeetingRoom, startOffice, stays, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Point = { x: number; y: number };
type Hook = {
  __workforces: {
    view(): Point & { zoom: number; following: boolean };
    position(): Point;
    hoverTip(): string | null;
    freeDeskIds(): string[];
    deskScreenPoint(id: string): Point;
    doorScreenPoint(id: string): Point;
    personScreenPoint(name: string): Point;
    robotScreenPoint(owner: string): Point;
    doors(): { id: string; closed: boolean }[];
  };
};
const view = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.view());
const zoom = async (page: Page) => (await view(page)).zoom;
const hoverTip = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTip());
const pointOf = (page: Page, what: "desk" | "door" | "person" | "robot", id: string) =>
  page.evaluate(([kind, name]) => (window as unknown as Hook).__workforces[`${kind as "desk"}ScreenPoint`](name!), [what, id]);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const middle = (page: Page) => page.evaluate(() => ({ x: innerWidth / 2, y: innerHeight / 2 }));

/** Leva o zoom até `target` pela roda, com o mouse no meio do mapa. */
async function wheelTo(page: Page, target: number): Promise<void> {
  const { x, y } = await middle(page);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, (-100 * Math.log(target / (await zoom(page)))) / Math.log(1.1));
  await expect.poll(() => zoom(page)).toBeCloseTo(target, 1);
}

async function drag(page: Page, by: Point): Promise<void> {
  const { x, y } = await middle(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by.x / 2, y + by.y / 2);
  await page.mouse.move(x + by.x, y + by.y);
  await page.mouse.up();
}

/** Arrasta o mapa até o alvo ficar perto do meio da tela, longe dos botões dos cantos, e devolve onde ele parou. */
async function bring(page: Page, find: () => Promise<Point>): Promise<Point> {
  const { x, y } = await middle(page);
  for (let i = 0; i < 12; i++) {
    const at = await find();
    const by = { x: Math.max(-x * 0.9, Math.min(x * 0.9, x - at.x)), y: Math.max(-y * 0.9, Math.min(y * 0.9, y - at.y)) };
    if (Math.hypot(by.x, by.y) < 20) break;
    const before = await view(page);
    await drag(page, by);
    await page.waitForTimeout(60);
    const after = await view(page);
    // Na borda do mapa a câmera para: o alvo já está à vista.
    if (before.x === after.x && before.y === after.y) break;
  }
  return find();
}

test("a roda para onde a pessoa deixar, as teclas pulam, o 0 volta, e o tamanho fica guardado (#138)", async () => {
  const page = await office.login(await office.account("dani"));
  const { x, y } = await middle(page);
  const note = page.locator(".zoom-note");
  expect(await view(page)).toMatchObject({ zoom: 2, following: true });
  await expect(note).toBeHidden();

  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 100);
  await expect.poll(() => zoom(page)).toBeCloseTo(2 / 1.1, 5);
  await expect(note).toContainText("1,8×");
  const rest = await zoom(page);
  await stays(() => zoom(page), rest, 300);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 100);
  await expect.poll(() => zoom(page)).toBe(1);
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, -100);
  await expect.poll(() => zoom(page)).toBe(4);

  await wheelTo(page, 1.4);
  await page.keyboard.press("+");
  await expect.poll(() => zoom(page)).toBe(2);
  await page.keyboard.press("+");
  await expect.poll(() => zoom(page)).toBe(3);
  await page.keyboard.press("-");
  await expect.poll(() => zoom(page)).toBe(2);
  // No tamanho normal e com o boneco no meio, não há para onde voltar.
  await expect(note).toHaveText("2×");
  await page.keyboard.press("NumpadAdd");
  await expect.poll(() => zoom(page)).toBe(3);
  await page.keyboard.press("0");
  await expect.poll(() => zoom(page)).toBe(2);
  await page.keyboard.press("-");
  await button(page, "Voltar ao normal (0)").click();
  await expect.poll(() => zoom(page)).toBe(2);
  await expect(note).toBeHidden({ timeout: 5_000 });

  // Digitando, as teclas são do texto.
  await page.keyboard.press("Enter");
  const field = page.getByRole("combobox", { name: "Mensagem" });
  await field.pressSequentially("-0+");
  await expect(field).toHaveValue("-0+");
  await stays(() => zoom(page), 2, 300);
  // O chat aberto não cobre a plaquinha.
  await page.mouse.move(x, 60);
  await page.mouse.wheel(0, 100);
  await expect(note).toBeVisible();
  const chatRight = await page.locator(".chat").evaluate((chat) => chat.getBoundingClientRect().right);
  await expect.poll(() => note.evaluate((one) => one.getBoundingClientRect().left)).toBeGreaterThan(chatRight);
  await page.keyboard.press("Escape");
  await expect(field).toBeHidden();

  await wheelTo(page, 2.6);
  // O deslize termina, e só depois o app grava.
  await page.waitForTimeout(900);
  const kept = await zoom(page);
  const dataDir = office.dataDirFor(page);
  await office.closeApp(office.appFor(page));
  const again = await office.launchApp({ dataDir });
  await again.page.waitForFunction(() => "__workforces" in window);
  await expect.poll(() => zoom(again.page)).toBeCloseTo(kept, 2);
  await expect(again.page.locator(".zoom-note")).toBeHidden();
  await office.closeApp(again.app);
});

test("arrastar move a câmera sem abrir nada, andar a traz de volta, e em qualquer tamanho o clique acerta (#138)", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  const bia = await office.login(await office.account("bia"));
  const caio = await office.connect(await office.account("caio"));
  caio.move({ x: 640, y: 420 });
  await office.startAgent(ana);
  await enterMeetingRoom(bia);
  await button(bia, "Iniciar reunião").click();
  await button(bia, "Fechar a sala").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.doors().some((door) => door.closed))).toBe(true);
  await walkTo(page, { x: 530, y: 416 });

  // Apertando em cima de uma mesa livre: arrastar leva a mesa junto com o mouse, e nada abre.
  const claim = page.getByRole("dialog", { name: "Ficar com esta mesa?" });
  const { x: centre } = await middle(page);
  const free = await page.evaluate(
    (x) => {
      const { freeDeskIds, deskScreenPoint } = (window as unknown as Hook).__workforces;
      return freeDeskIds().sort((a, b) => Math.abs(deskScreenPoint(a).x - x) - Math.abs(deskScreenPoint(b).x - x))[0]!;
    },
    centre,
  );
  const desk = await pointOf(page, "desk", free);
  await page.mouse.move(desk.x, desk.y);
  await page.mouse.down();
  await page.mouse.move(desk.x - 30, desk.y);
  await page.mouse.move(desk.x - 60, desk.y);
  await expect.poll(async () => Math.round((await pointOf(page, "desk", free)).x)).toBe(Math.round(desk.x - 60));
  await page.mouse.up();
  expect((await view(page)).following).toBe(false);
  await expect(button(page, "Voltar ao normal (0)")).toBeVisible();
  await stays(() => claim.count(), 0, 300);
  // Longe do boneco, a plaquinha não some.
  await page.waitForTimeout(3_200);
  await expect(button(page, "Voltar ao normal (0)")).toBeVisible();
  await page.keyboard.down("ArrowLeft");
  await expect.poll(async () => (await view(page)).following).toBe(true);
  await page.keyboard.up("ArrowLeft");

  for (const size of [1, 1.5, 3]) {
    await wheelTo(page, size);
    const seen = await bring(page, () => pointOf(page, "desk", free));
    await page.mouse.click(seen.x, seen.y);
    await expect(claim).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(claim).toBeHidden();

    const person = await bring(page, () => pointOf(page, "person", "caio"));
    await page.mouse.move(person.x, person.y);
    await expect.poll(() => hoverTip(page)).toBe("Cutucar caio");
    await page.mouse.click(person.x, person.y);
    await expect(page.locator(".wf-aviso")).toContainText("caio");

    const door = await bring(page, () => pointOf(page, "door", "porta-reuniao"));
    await page.mouse.move(door.x, door.y);
    await expect.poll(() => hoverTip(page)).toBe("Bater na porta");

    const robot = await bring(page, () => pointOf(page, "robot", "ana"));
    await page.mouse.click(robot.x, robot.y, { button: "right" });
    await expect(page.locator(".agent-context")).toBeVisible();
    // Mudar o tamanho fecha o menu, que ficaria longe do robô.
    await page.mouse.move(robot.x - 60, robot.y);
    await page.mouse.wheel(0, 10);
    await expect(page.locator(".agent-context")).toHaveCount(0);
    await page.keyboard.press("0");
    await expect.poll(() => view(page)).toMatchObject({ zoom: 2, following: true });
  }
});
