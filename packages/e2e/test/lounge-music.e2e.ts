import { expect, test, type Page } from "@playwright/test";
import type { AppBridge, DecorPiece, Point } from "@workforces/protocol";
import { pickStatus, positionOf, startOffice, stays, walkTo } from "./support/office.js";

const SIZE = { width: 1240, height: 800 };
/** O toca-discos na mesa do lounge da planta Clássica: um ponto no meio dele. */
const DEVICE = { x: 648, y: 164 };
/** A seta que flutua em cima dele, em Decorar. */
const ARROW = { x: 648, y: 143 };

type Hook = {
  __wfMusic: { state(): { track: string | null; at: number; gain: number } };
  __workforces: { pieces(): DecorPiece[]; mapScreenPoint(x: number, y: number): Point; view(): { zoom: number } };
  workforces: AppBridge;
};
const music = (page: Page) => page.evaluate(() => (window as unknown as Hook).__wfMusic.state());
const gainOf = async (page: Page) => Math.round((await music(page)).gain * 100) / 100;

/** Do começo do escritório até dentro da sala do lounge, na planta Clássica. */
async function enterLounge(page: Page): Promise<void> {
  await walkTo(page, { x: 530, y: 416 }, ["x", "y"]);
  await walkTo(page, { x: 736, y: 416 }, ["x"]);
  await walkTo(page, { x: 736, y: 262 }, ["y"]);
}
async function leaveLounge(page: Page): Promise<void> {
  await walkTo(page, { x: 736, y: 416 }, ["x", "y"]);
}

/** O escritório inteiro à vista: o aparelho aparece de qualquer lugar. */
async function zoomOut(page: Page): Promise<void> {
  await page.mouse.move(SIZE.width / 2, SIZE.height / 2);
  await page.mouse.wheel(0, 3000);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.view().zoom)).toBe(1);
}
async function clickDevice(page: Page, point = DEVICE): Promise<void> {
  const at = await page.evaluate(({ x, y }) => (window as unknown as Hook).__workforces.mapScreenPoint(x, y), point);
  await page.mouse.move(at.x, at.y, { steps: 3 });
  await page.mouse.click(at.x, at.y);
}
const card = (page: Page) => page.getByRole("group", { name: "Música do lounge" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** As duas na mesma faixa e no mesmo ponto dela. */
async function together(a: Page, b: Page, track: string): Promise<void> {
  await expect.poll(async () => [(await music(a)).track, (await music(b)).track]).toEqual([track, track]);
  await expect.poll(async () => {
    const [mine, hers] = await Promise.all([music(a), music(b)]);
    return Math.abs(mine.at - hers.at);
  }).toBeLessThan(1.5);
}

async function openSounds(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await button(page, "Configurações").click();
  await page.getByRole("tab", { name: "Sons" }).click();
}
async function closeSounds(page: Page): Promise<void> {
  for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("a música toca só para quem está no lounge: sobe ao entrar e some ao sair (#125)", async () => {
  const office = await startOffice();
  try {
    const ana = await office.login(await office.account("ana"));
    expect(await music(ana)).toEqual({ track: null, at: 0, gain: 0 });
    await enterLounge(ana);
    await expect.poll(() => gainOf(ana)).toBe(0.4);
    const { track, at } = await music(ana);
    expect(track).toBe("windows-down");
    // Anda de verdade, no ponto em que o servidor está.
    await expect.poll(async () => (await music(ana)).at).toBeGreaterThan(at + 1);
    await leaveLounge(ana);
    await expect.poll(() => music(ana)).toMatchObject({ track: null, gain: 0 });
  } finally {
    await office.stop();
  }
});

test("duas pessoas no lounge ouvem a mesma faixa, e o aparelho passa a faixa para as duas (#125)", async () => {
  test.setTimeout(240_000);
  const office = await startOffice();
  try {
    const ana = await office.login(await office.account("ana"), SIZE);
    const bia = await office.login(await office.account("bia"), SIZE);
    await enterLounge(bia);
    await expect.poll(() => gainOf(bia)).toBe(0.4);

    // De fora do lounge, o clique no aparelho leva ana até lá e mostra a música ao chegar.
    await walkTo(ana, { x: 530, y: 416 }, ["x", "y"]);
    await zoomOut(ana);
    await clickDevice(ana);
    await expect(card(ana)).toBeVisible({ timeout: 15_000 });
    await expect(card(ana).getByRole("status")).toContainText("Windows Down");
    await expect.poll(() => gainOf(ana)).toBe(0.4);
    await together(ana, bia, "windows-down");
    await ana.screenshot({ path: "test-results/musica-cartao.png" });

    // Quem passa a faixa passa para as duas, para a frente e para trás.
    await button(ana, "Próxima faixa").click();
    await expect(card(ana).getByRole("status")).toContainText("2 Hour Delay");
    await together(ana, bia, "2-hour-delay");
    await button(ana, "Faixa anterior").click();
    await together(ana, bia, "windows-down");
    await button(ana, "Próxima faixa").click();
    await together(ana, bia, "2-hour-delay");

    // Bia entra de novo no escritório e volta para a faixa e o ponto de agora.
    await bia.reload();
    await bia.waitForFunction(() => "__wfMusic" in window);
    await together(ana, bia, "2-hour-delay");

    // O Esc fecha só o cartão; o clique no aparelho o abre e o fecha.
    await ana.keyboard.press("Escape");
    await expect(card(ana)).toHaveCount(0);
    await expect(ana.getByRole("dialog")).toHaveCount(0);
    await clickDevice(ana);
    await expect(card(ana)).toBeVisible();
    await clickDevice(ana);
    await expect(card(ana)).toHaveCount(0);

    // Enquanto bia fala, a música de ana abaixa; depois volta.
    await bia.keyboard.down("v");
    await expect.poll(() => gainOf(ana)).toBe(0.1);
    await bia.keyboard.up("v");
    await expect.poll(() => gainOf(ana)).toBe(0.4);

    // Sentada na poltrona, ana vê a música sem levantar; ao sair do lounge, o cartão fecha com ela.
    await walkTo(ana, { x: 612, y: 226 }, ["y"]);
    await expect.poll(() => positionOf(ana, "ana")).toEqual({ x: 618, y: 234 });
    await clickDevice(ana);
    await expect(card(ana)).toBeVisible();
    await stays(() => positionOf(ana, "ana"), { x: 618, y: 234 });
    await walkTo(ana, { x: 596, y: 262 }, ["x", "y"]);
    await walkTo(ana, { x: 736, y: 416 }, ["x", "y"]);
    await expect(card(ana)).toHaveCount(0);
    await expect.poll(() => gainOf(ana)).toBe(0);
    await expect.poll(() => gainOf(bia)).toBe(0.4);
  } finally {
    await office.stop();
  }
});

test("desligar, mutar todos e ficar Ocupado calam a música só para a pessoa, e o cartão diz como ela volta (#125)", async () => {
  test.setTimeout(180_000);
  const office = await startOffice();
  try {
    const account = await office.account("ana");
    const ana = await office.login(account, SIZE);
    await enterLounge(ana);
    await zoomOut(ana);
    await expect.poll(() => gainOf(ana)).toBe(0.4);

    // O volume se ouve ao arrastar e é gravado ao soltar.
    const saved = () => ana.evaluate(() => (window as unknown as Hook).workforces.prefs.music.get());
    await openSounds(ana);
    const volume = ana.getByRole("slider", { name: "Volume da música" });
    await volume.evaluate((el: HTMLInputElement) => {
      el.value = "20";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect.poll(() => gainOf(ana)).toBe(0.2);
    expect(await saved()).toEqual({ on: true, volume: 0.4 });
    await volume.evaluate((el: HTMLInputElement) => el.dispatchEvent(new Event("change", { bubbles: true })));
    await expect.poll(saved).toEqual({ on: true, volume: 0.2 });

    // Desligada em Sons, e ligada de volta pelo cartão.
    const option = ana.getByRole("checkbox", { name: "Música do lounge" });
    await option.uncheck();
    await expect.poll(() => gainOf(ana)).toBe(0);
    await closeSounds(ana);
    await clickDevice(ana);
    await expect(card(ana)).toContainText("A música está desligada para você.");
    await ana.screenshot({ path: "test-results/musica-desligada.png" });
    await card(ana).getByRole("button", { name: "Ligar" }).click();
    await expect.poll(() => gainOf(ana)).toBe(0.2);
    await expect(card(ana).getByRole("button", { name: "Ligar" })).toHaveCount(0);
    await ana.keyboard.press("Escape");
    await openSounds(ana);
    await expect(option).toBeChecked();
    await closeSounds(ana);

    // "Mutar todos" cala a música junto.
    await button(ana, "Mutar todos").click();
    await expect.poll(() => gainOf(ana)).toBe(0);
    await clickDevice(ana);
    await expect(card(ana)).toContainText("Você mutou todos, e a música também.");
    await card(ana).getByRole("button", { name: "Desmutar todos" }).click();
    await expect.poll(() => gainOf(ana)).toBe(0.2);

    // Ocupado: a música para e o cartão fecha; ao voltar, ela volta.
    await pickStatus(ana, "Ocupado");
    await expect.poll(() => gainOf(ana)).toBe(0);
    await expect(card(ana)).toHaveCount(0);
    await button(ana, "Voltar para Disponível").click();
    await expect.poll(() => gainOf(ana)).toBe(0.2);

    // Em foco (#177), o personagem vai para a mesa; quem volta ao lounge continua ouvindo.
    await pickStatus(ana, "Em foco sem limite");
    await expect(button(ana, "Todos mutados até o foco acabar")).toBeVisible();
    await walkTo(ana, { x: 736, y: 416 }, ["y"]); // a tecla interrompe a ida
    await walkTo(ana, { x: 736, y: 262 }, ["x", "y"]);
    await expect.poll(() => gainOf(ana)).toBe(0.2);
    await stays(() => gainOf(ana), 0.2);
    await button(ana, "Encerrar").click();

    // A escolha continua depois de fechar e abrir o app.
    await openSounds(ana);
    await option.uncheck();
    await expect.poll(saved).toEqual({ on: false, volume: 0.2 });
    const dataDir = office.dataDirFor(ana);
    await office.closeApp(office.appFor(ana));
    const again = await office.launchApp({ dataDir, name: "ana" });
    expect(await again.page.evaluate(() => (window as unknown as Hook).workforces.prefs.music.get())).toEqual({ on: false, volume: 0.2 });
  } finally {
    await office.stop();
  }
});

test("em Decorar dá para trocar o aparelho por outro, e ele não sai do lounge (#125)", async () => {
  test.setTimeout(180_000);
  const office = await startOffice({ admins: ["ana"] });
  try {
    const ana = await office.login(await office.account("ana"), SIZE);
    const bia = await office.login(await office.account("bia"), SIZE);
    const devices = async (page: Page) => (await page.evaluate(() => (window as unknown as Hook).__workforces.pieces())).filter(({ sprite }) => sprite.startsWith("music-")).map(({ sprite, x, y }) => `${sprite} ${x} ${y}`);
    await enterLounge(bia);
    await zoomOut(bia);
    await clickDevice(bia);
    await expect(card(bia)).toBeVisible();
    await zoomOut(ana);
    await button(ana, "Escritório").click();
    await button(ana, "Decorar").click();
    await expect(ana.getByRole("heading", { name: "Decorando o escritório" })).toBeVisible();
    // A seta em cima dele mostra que dá para trocá-lo, e o clique nela o escolhe.
    await ana.screenshot({ path: "test-results/musica-seta.png" });
    await clickDevice(ana, ARROW);
    await expect(ana.getByText("Fica sempre neste lugar.")).toBeVisible();
    await expect(button(ana, "Tirar (Del)")).toHaveCount(0);
    await ana.keyboard.press("Delete");
    await expect(ana.getByText("Fica sempre neste lugar.")).toBeVisible();
    await button(ana, "Opção 2 de 8").click();
    await ana.screenshot({ path: "test-results/musica-decorar.png" });
    await button(ana, "Salvar").click();
    await expect.poll(() => devices(bia)).toEqual(["music-radio-wood 648 186"]);

    // O cartão de bia continua aberto, em cima do rádio, e a música não para.
    await expect(card(bia)).toBeVisible();
    expect(await gainOf(bia)).toBe(0.4);
    await clickDevice(bia);
    await expect(card(bia)).toHaveCount(0);
    await clickDevice(bia);
    await expect(card(bia).getByRole("status")).toContainText("Windows Down");
    await bia.screenshot({ path: "test-results/musica-radio.png" });
  } finally {
    await office.stop();
  }
});
