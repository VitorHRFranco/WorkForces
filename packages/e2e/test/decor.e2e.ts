import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { DecorPiece, Point } from "@workforces/protocol";
import { PASSWORD, closeApp, freePort, launchApp, pickFirstFreeDesk, positionOf, startOffice, walkTo } from "./support/office.js";

const SIZE = { width: 1240, height: 800 };
/** Ligar sobe o servidor, e trocar o visual o reinicia. */
const START_MS = 30_000;

type Hook = { __workforces: { pieces(): DecorPiece[]; mapScreenPoint(x: number, y: number): Point; choosing(): boolean; myDeskId(): string | null } };
/** As peças na tela, numa ordem que não depende de quando cada uma entrou. */
const piecesOf = async (page: Page) => (await page.evaluate(() => (window as unknown as Hook).__workforces.pieces())).map(({ sprite, x, y }) => `${sprite} ${x} ${y}`).sort();
const pointOf = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => (window as unknown as Hook).__workforces.mapScreenPoint(x!, y!), [x, y]);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const title = (page: Page) => page.getByRole("heading", { name: "Decorando o escritório" });
const reason = (page: Page) => page.locator(".decor-motivo");

async function decorate(page: Page): Promise<void> {
  await button(page, "Escritório").click();
  await button(page, "Decorar").click();
}

/** Pega a peça na bandeja e clica neste ponto do mapa (o meio dela fica sob o mouse). */
async function put(page: Page, category: string, piece: string, x: number, y: number): Promise<void> {
  await page.locator(".decor-abas").getByRole("button", { name: category }).click();
  await page.locator(".decor-pecas").getByRole("button", { name: piece, exact: true }).click();
  await clickMap(page, x, y);
}

async function clickMap(page: Page, x: number, y: number): Promise<void> {
  const at = await pointOf(page, x, y);
  await page.mouse.move(at.x, at.y, { steps: 3 });
  await page.mouse.click(at.x, at.y);
}

/** O escritório inteiro à vista, para clicar em qualquer canto dele. */
async function zoomOut(page: Page): Promise<void> {
  await page.mouse.move(SIZE.width / 2, SIZE.height / 2);
  await page.mouse.wheel(0, 3000);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __workforces: { view(): { zoom: number } } }).__workforces.view().zoom)).toBe(1);
}

test("decorar: colocar, virar, trocar a cor, tirar e salvar; os outros veem na hora, e a vez passa de um para o outro (#127)", async () => {
  test.setTimeout(240_000);
  const office = await startOffice({ admins: ["ana"] });
  try {
    const ana = await office.login(await office.account("ana"), SIZE);
    const bia = await office.login(await office.account("bia"));
    const original = await piecesOf(ana);

    // Bia não é admin: o menu não tem "Decorar". Ela fica onde o sofá vai entrar.
    await button(bia, "Escritório").click();
    await expect(button(bia, "Menu (Esc)")).toBeVisible();
    await expect(button(bia, "Decorar")).toHaveCount(0);
    await bia.keyboard.press("Escape");
    await walkTo(bia, { x: 440, y: 284 });

    await zoomOut(ana);
    await decorate(ana);
    await expect(title(ana)).toBeVisible();

    // Na frente de uma porta ela não fica: diz por quê, e o clique não a coloca.
    await put(ana, "Mesas e jogos", "Mesa alta", 736, 330);
    await expect(reason(ana)).toHaveText("Fecha a passagem da porta.");
    expect(await piecesOf(ana)).toEqual(original);
    await expect(button(ana, "Salvar")).toBeDisabled();
    await ana.keyboard.press("Escape");
    await expect(reason(ana)).toBeEmpty();

    // Uma poltrona, virada e de outra cor.
    await put(ana, "Assentos", "Poltrona", 184, 272);
    await button(ana, "Girar (R)").click();
    await button(ana, "Opção 4 de 8").click();
    await ana.keyboard.press("Escape");
    await expect.poll(async () => (await piecesOf(ana)).filter((piece) => !original.includes(piece))).toEqual(["armchair-green-right 184 288"]);

    // Tirar um vaso, e desfazer.
    const [fern] = original.filter((piece) => piece.startsWith("plant-fern 46 "));
    await clickMap(ana, 46, Number(fern!.split(" ")[2]) - 20);
    await ana.keyboard.press("Delete");
    await expect.poll(() => piecesOf(ana)).not.toContain(fern);
    await button(ana, "Desfazer").click();
    await expect.poll(() => piecesOf(ana)).toContain(fern);

    await put(ana, "Assentos", "Sofá", 440, 269);
    await expect(reason(ana)).toBeEmpty();
    // Até salvar, só ana vê.
    expect(await piecesOf(bia)).toEqual(original);
    await button(ana, "Salvar").click();
    await expect(title(ana)).toHaveCount(0);
    await expect(ana.getByText("Decoração salva.")).toBeVisible();
    await expect(bia.getByText("ana mudou a decoração do escritório.")).toBeVisible();
    const saved = [...original, "armchair-green-right 184 288", "sofa-white 440 288"].sort();
    await expect.poll(() => piecesOf(bia)).toEqual(saved);
    expect(await piecesOf(ana)).toEqual(saved);

    // Bia foi para o lado do sofá, e senta nele.
    const beside = (await positionOf(bia, "bia"))!;
    expect(beside.y <= 268 || beside.y >= 288 || beside.x <= 394 || beside.x >= 486, JSON.stringify(beside)).toBe(true);
    await walkTo(bia, { x: 418, y: beside.y }, ["x"]);
    await walkTo(bia, { x: 418, y: 300 }, ["y"]);
    await expect.poll(() => positionOf(ana, "bia")).toEqual({ x: 418, y: 296 });

    // Promovida, bia assume a vez de ana, que perde o que não salvou e fica sabendo.
    await ana.locator(".office-online").click();
    await button(ana, "Promover bia a admin").click();
    await expect(button(ana, "Tirar admin de bia")).toBeVisible();
    await ana.locator(".office-online").click();
    await decorate(ana);
    await put(ana, "Escritório", "Caixa", 600, 240);
    await expect.poll(async () => (await piecesOf(ana)).length + 1).toBeGreaterThan(saved.length);
    await decorate(bia);
    await expect(bia.getByRole("heading", { name: "ana está decorando agora" })).toBeVisible();
    await button(bia, "Assumir").click();
    await expect(title(bia)).toBeVisible();
    await expect(title(ana)).toHaveCount(0);
    await expect(ana.getByText("bia assumiu a decoração. O que você não salvou se perdeu.")).toBeVisible();
    expect(await piecesOf(ana)).toEqual(saved);

    // De volta ao que veio na planta.
    await button(bia, "Voltar ao original").click();
    await expect.poll(() => piecesOf(bia)).toEqual(original);
    await button(bia, "Salvar").click();
    await expect.poll(() => piecesOf(ana)).toEqual(original);

    // Sair com mudanças pergunta antes, e o que não foi salvo se perde.
    await decorate(ana);
    await put(ana, "Escritório", "Caixa", 440, 280);
    await ana.keyboard.press("Escape");
    await ana.keyboard.press("Escape");
    await button(ana, "Continuar decorando").click();
    await expect(title(ana)).toBeVisible();
    await button(ana, "Cancelar").click();
    await button(ana, "Sair sem salvar").click();
    await expect(title(ana)).toHaveCount(0);
    expect(await piecesOf(ana)).toEqual(original);
  } finally {
    await office.stop();
  }
});

test("cada planta com cada visual guarda a própria decoração, também depois de reiniciar (#127)", async () => {
  test.setTimeout(240_000);
  const dir = mkdtempSync(join(tmpdir(), "wf-e2e-decorar-"));
  const { app, page } = await launchApp(dir, { name: "ana", size: SIZE, firstPort: await freePort() });
  try {
    await button(page, "Criar escritório").click();
    await page.getByRole("textbox", { name: "Nome do escritório" }).fill("Escritório da ana");
    await expect(page.getByText("Cada planta com cada visual guarda a própria decoração.")).toHaveCount(0);
    await button(page, "Criar e entrar").click();
    await page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD, { timeout: START_MS });
    await button(page, "Entrar").click();
    await page.waitForFunction(() => (window as unknown as Partial<Hook>).__workforces?.choosing() === true, undefined, { timeout: START_MS });
    await pickFirstFreeDesk(page);

    await zoomOut(page);
    const corporate = await piecesOf(page);
    await decorate(page);
    await put(page, "Escritório", "Lixeira", 440, 280);
    await button(page, "Salvar").click();
    await expect(title(page)).toHaveCount(0);
    const decorated = await piecesOf(page);
    expect(decorated.filter((piece) => !corporate.includes(piece))).toEqual([expect.stringMatching(/^bin 440 /)]);

    const change = async (look: RegExp) => {
      await page.keyboard.press("Escape");
      await button(page, "Sair do escritório").click();
      await button(page, "Meu escritório").click();
      await button(page, "Configurar").click();
      await expect(page.getByText("Cada planta com cada visual guarda a própria decoração.")).toBeVisible();
      await page.getByRole("radio", { name: look }).click();
      await button(page, "Salvar").click();
      await expect(button(page, "Desligar")).toBeVisible({ timeout: START_MS });
      await button(page, "Entrar").click();
      await page.waitForFunction(() => (window as unknown as Partial<Hook>).__workforces?.myDeskId() != null, undefined, { timeout: START_MS });
    };
    await change(/^Estúdio/);
    const studio = await piecesOf(page);
    expect(studio).not.toContain(decorated.find((piece) => !corporate.includes(piece)));
    await change(/^Corporativo/);
    expect(await piecesOf(page)).toEqual(decorated);
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
