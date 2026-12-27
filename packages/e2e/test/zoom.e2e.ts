import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { PNG } from "pngjs";
import { enterMeetingRoom, openTv, startOffice, stays, walkTo, type Office } from "./support/office.js";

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
    await drag(page, by);
    await page.waitForTimeout(60);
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
  // Só o tamanho, sem botão.
  await expect(note).toHaveText("2×");
  await page.keyboard.press("NumpadAdd");
  await expect.poll(() => zoom(page)).toBe(3);
  await expect(note).toHaveText("3×");
  await page.keyboard.press("0");
  await expect.poll(() => zoom(page)).toBe(2);
  await expect(note).toHaveText("2×");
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
  await openTv(bia);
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
  await stays(() => claim.count(), 0, 300);
  // Arrastar não muda o tamanho: a plaquinha não aparece.
  await expect(page.locator(".zoom-note")).toBeHidden();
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

test("a câmera fica no boneco em qualquer tamanho, também junto da parede, e arrastando o mapa não se perde (#138)", async () => {
  const page = await office.login(await office.account("fabi"));
  const me = () => page.evaluate(() => (window as unknown as Hook).__workforces.position());
  /** Quanto o meio da tela está longe do boneco, em px do mapa. */
  const off = async () => {
    const [at, seen] = [await me(), await view(page)];
    return Math.max(Math.abs(at.x - seen.x), Math.abs(at.y - seen.y));
  };
  // Perto da parede da esquerda, e no canto de baixo.
  for (const path of [[{ x: 100, y: 284 }], [{ x: 250, y: 416 }, { x: 40, y: 416 }]]) {
    for (const spot of path) await walkTo(page, spot);
    for (const size of [2, 1.3, 1, 3]) {
      await wheelTo(page, size);
      await expect.poll(off).toBeLessThanOrEqual(1);
    }
    await wheelTo(page, 1.3);
    await page.screenshot({ path: `test-results/zoom-canto-${path.length}.png` });
  }
  // Andar move o mapa, e não o boneco: ele não sai do meio.
  const before = await view(page);
  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => (await view(page)).x - before.x).toBeGreaterThan(40);
  expect(await off()).toBeLessThanOrEqual(6);
  await page.keyboard.up("ArrowRight");

  for (let i = 0; i < 6; i++) await drag(page, { x: 500, y: 300 });
  await expect.poll(() => view(page)).toMatchObject({ x: 0, y: 0, following: false });
  await page.keyboard.press("0");
  await expect.poll(off).toBeLessThanOrEqual(1);
});

test("com o chat e o terminal abertos numa janela estreita, a plaquinha não cobre nenhum dos dois (#138)", async () => {
  const eva = await office.account("eva");
  const page = await office.login(eva, { width: 960, height: 640 });
  await office.startAgent(eva);
  await button(page, "Meus agentes").click();
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await expect(panel).toContainText("agente de brinquedo");
  await page.mouse.click(300, 300);
  await page.keyboard.press("Enter");
  const chat = page.locator(".chat");
  await expect(chat).toBeVisible();
  await page.mouse.move(300, 120);
  await page.mouse.wheel(0, 100);
  const note = page.locator(".zoom-note");
  await expect(note).toBeVisible();
  // As caixas são lidas depois das animações de entrada.
  await page.waitForTimeout(400);
  const [noteBox, chatBox, panelBox] = await Promise.all([note.boundingBox(), chat.boundingBox(), page.locator(".desk-panel").boundingBox()]);
  expect(noteBox!.x + noteBox!.width).toBeLessThanOrEqual(panelBox!.x);
  expect(noteBox!.y + noteBox!.height).toBeLessThanOrEqual(chatBox!.y);
  expect(noteBox!.x).toBeGreaterThanOrEqual(0);
  expect(noteBox!.y).toBeGreaterThanOrEqual(0);
  await page.screenshot({ path: "test-results/zoom-chat-e-terminal.png" });
});

test("num tamanho quebrado, nenhum risco aparece nas emendas do piso (#138)", async () => {
  // O mesmo mapa com o piso todo de um bloco só, de uma cor, e os vizinhos dele na folha em preto: o que não for da cor é um risco,
  // do bloco vizinho ou do fundo.
  const COLOR = [200, 60, 180];
  const TILE = { size: 32, column: 1, row: 1 };
  const maps = fileURLToPath(new URL("../../../assets/map/", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "wf-e2e-mapa-"));
  const tiles = PNG.sync.read(readFileSync(join(maps, "office.png")));
  for (let y = 0; y < tiles.height; y++) {
    for (let x = 0; x < tiles.width; x++) {
      const painted = Math.floor(x / TILE.size) === TILE.column && Math.floor(y / TILE.size) === TILE.row;
      tiles.data.set([...(painted ? COLOR : [0, 0, 0]), 255], (y * tiles.width + x) * 4);
    }
  }
  const map = JSON.parse(readFileSync(join(maps, "office.tmj"), "utf8")) as { layers: { name: string; data?: number[] }[] };
  const ground = map.layers.find((layer) => layer.name === "floor")!;
  ground.data = ground.data!.map(() => 1 + TILE.row * (tiles.width / TILE.size) + TILE.column);
  writeFileSync(join(dir, "office.tmj"), JSON.stringify(map));
  writeFileSync(join(dir, "office.png"), PNG.sync.write(tiles));
  let plain: Office | undefined;
  try {
    plain = await startOffice({ mapFile: join(dir, "office.tmj") });
    const page = await plain.login(await plain.account("gil"), { width: 1100, height: 640 });
    // Piso sem móveis, com quatro emendas de pé e uma deitada, longe do boneco (que nasce em 288, 284).
    const floor = { x0: 410, y0: 240, x1: 530, y1: 280 };
    const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    const start = await view(page);
    await drag(page, { x: (start.x - (floor.x0 + floor.x1) / 2) * start.zoom, y: 0 });
    for (const target of [2, 1.5, 2.5, 2.7, 3.3]) {
      await wheelTo(page, target);
      await page.waitForTimeout(300);
      const at = await view(page);
      const toScreen = (x: number, y: number) => ({ x: size.width / 2 + (x - at.x) * at.zoom, y: size.height / 2 + (y - at.y) * at.zoom });
      const from = toScreen(floor.x0, floor.y0);
      const to = toScreen(floor.x1, floor.y1);
      const clip = { x: Math.ceil(from.x), y: Math.ceil(from.y), width: Math.floor(to.x - from.x) - 1, height: Math.floor(to.y - from.y) - 1 };
      expect(clip.x + clip.width, "o pedaço de piso saiu da tela").toBeLessThan(size.width);
      const { data } = PNG.sync.read(await page.screenshot({ clip, scale: "css" }));
      let off = 0;
      for (let i = 0; i < data.length; i += 4) if (COLOR.some((value, channel) => Math.abs(value - data[i + channel]!) > 3)) off++;
      expect(off, `pixels de outra cor em ${target}×`).toBe(0);
    }
  } finally {
    await plain?.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
