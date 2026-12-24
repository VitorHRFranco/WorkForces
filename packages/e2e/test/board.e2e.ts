import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { enterMeetingRoom, startOffice, stubSaveImage, walkTo, type Office } from "./support/office.js";

let office: Office;
let exportDir: string;

test.beforeEach(async () => {
  office = await startOffice();
  exportDir = mkdtempSync(join(tmpdir(), "wf-board-e2e-"));
});

test.afterEach(async () => {
  await office?.stop();
  rmSync(exportDir, { recursive: true, force: true });
});

type Hook = {
  __workforces: {
    boardScreenPoint(id: string): { x: number; y: number } | null;
    hoverTip(): string | null;
    position(): { x: number; y: number };
  };
};

const boardDialog = (page: Page) => page.getByRole("dialog", { name: "Quadro branco" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const boardPoint = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.boardScreenPoint("quadro-reuniao"));
const hoverTip = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTip());
const positionOf = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.position());

/** Conta pixels desenhados (alpha > 20) na camada estática do quadro. */
async function drawnPixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(".board-canvas-static");
    if (!canvas || canvas.width === 0 || canvas.height === 0) return 0;
    const ctx = canvas.getContext("2d");
    if (!ctx) return 0;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 20) count++;
    return count;
  });
}

/** Pega um post-it novo na barra e o coloca neste ponto do quadro (0..1). */
async function placeNote(page: Page, color: string, at: [number, number]): Promise<void> {
  await boardDialog(page).getByRole("button", { name: `Novo post-it (${color})` }).click();
  const box = (await page.locator(".board-surface").boundingBox())!;
  await page.mouse.click(box.x + box.width * at[0], box.y + box.height * at[1]);
}

/** Há tinta neste ponto do quadro (coordenadas normalizadas 0..1), numa vizinhança de poucos pixels. */
async function inkAt(page: Page, at: [number, number]): Promise<boolean> {
  return page.evaluate(([x, y]) => {
    const canvas = document.querySelector<HTMLCanvasElement>(".board-canvas-static")!;
    const data = canvas.getContext("2d")!.getImageData(Math.round(canvas.width * x) - 4, Math.round(canvas.height * y) - 4, 9, 9).data;
    return data.some((value, i) => i % 4 === 3 && value > 20);
  }, at);
}

/** Desenha uma linha com o ponteiro sobre a superfície do quadro (coordenadas normalizadas 0..1). */
async function drawLine(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const box = (await page.locator(".board-surface").boundingBox())!;
  const x0 = box.x + box.width * from[0];
  const y0 = box.y + box.height * from[1];
  const x1 = box.x + box.width * to[0];
  const y1 = box.y + box.height * to[1];
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) {
    await page.mouse.move(x0 + ((x1 - x0) * step) / 8, y0 + ((y1 - y0) * step) / 8);
  }
  await page.mouse.up();
}

test("quadro branco: parede, post-it preso, desenho real, desfazer, reservado, PNG 3200x1800 e sair da sala (#119)", async () => {
  const savedPng = join(exportDir, "quadro-salvo.png");
  const ana = await office.login(await office.account("ana"));
  await stubSaveImage(office.appFor(ana), savedPng);
  const bia = await office.login(await office.account("bia"));
  const caio = await office.login(await office.account("caio"));

  // Caio, fora da sala, não tem o botão "Quadro".
  await expect(button(caio, "Quadro")).toHaveCount(0);

  // Ana entra na sala, chega perto do fundo (enquadrando o quadro na janela 960×640) e abre clicando na parede.
  await enterMeetingRoom(ana);
  await expect(button(ana, "Quadro")).toBeVisible();
  await walkTo(ana, { x: 850, y: 128 }, ["x", "y"]);
  const wallPoint = (await boardPoint(ana))!;
  expect(wallPoint).not.toBeNull();
  await ana.mouse.move(wallPoint.x, wallPoint.y);
  await expect.poll(() => hoverTip(ana)).toBe("Abrir o quadro");
  await ana.mouse.click(wallPoint.x, wallPoint.y);

  const anaDialog = boardDialog(ana);
  await expect(anaDialog).toBeVisible();
  await expect(anaDialog).toContainText("Todos na sala veem e mexem.");

  // Cabe na janela 960×640 sem barra de rolagem e mantém proporção 16:9.
  const layout = await ana.evaluate(() => {
    const modal = document.querySelector<HTMLElement>(".board-modal")!;
    const surface = document.querySelector<HTMLElement>(".board-surface")!;
    return {
      overflowY: modal.scrollHeight - modal.clientHeight,
      overflowX: modal.scrollWidth - modal.clientWidth,
      ratio: surface.clientWidth / surface.clientHeight,
    };
  });
  expect(layout.overflowY).toBeLessThanOrEqual(2);
  expect(layout.overflowX).toBeLessThanOrEqual(2);
  expect(Math.abs(layout.ratio - 16 / 9)).toBeLessThan(0.05);

  // Ana cria um post-it amarelo e escreve nele (fica segurando enquanto edita).
  await placeNote(ana, "amarelo", [0.47, 0.45]);
  const anaEditor = anaDialog.locator("textarea.board-note-editor");
  await expect(anaEditor).toBeFocused();
  await anaEditor.fill("Pauta da sprint");

  // Bia entra na sala e abre o quadro pelo botão "Quadro": vê o post-it e que ana está mexendo.
  await enterMeetingRoom(bia, 900);
  await button(bia, "Quadro").click();
  const biaDialog = boardDialog(bia);
  await expect(biaDialog).toBeVisible();
  await expect(biaDialog.locator(".board-note-body")).toContainText("Pauta da sprint");
  await expect(biaDialog.locator(".board-note-holder")).toHaveText("ana está mexendo");

  // Bia tenta pegar/editar o post-it preso por ana: continua travado e não abre editor.
  await biaDialog.getByRole("button", { name: "Mover", exact: true }).click();
  await biaDialog.locator(".board-note").first().dblclick();
  await expect(biaDialog.locator("textarea.board-note-editor")).toHaveCount(0);
  await expect(biaDialog.locator(".board-toast")).toHaveText("ana está mexendo");

  // Ana termina de escrever com Esc (o modal continua aberto) e move o post-it com a seta sem mover o avatar.
  const anaPosBefore = await positionOf(ana);
  await ana.keyboard.press("Escape");
  await expect(anaDialog).toBeVisible();
  await expect(anaDialog.locator("textarea.board-note-editor")).toHaveCount(0);
  await expect(biaDialog.locator(".board-note-holder")).toHaveCount(0);
  const noteLeft = (page: Page) => page.locator(".board-note-wrap").first().evaluate((el) => Number.parseFloat((el as HTMLElement).style.left));
  const leftBefore = await noteLeft(ana);
  // Cinco setas seguidas, sem esperar o servidor: nenhuma se perde nem volta, e bia vê a mesma posição.
  for (let i = 0; i < 5; i++) await ana.keyboard.press("ArrowRight");
  const leftAfter = leftBefore + (5 * 20 * 100) / 1600;
  await expect.poll(() => noteLeft(bia)).toBeCloseTo(leftAfter, 3);
  expect(await noteLeft(ana)).toBeCloseTo(leftAfter, 3);
  await expect(anaDialog.locator(".board-toast")).toHaveCount(0);
  expect(await positionOf(ana)).toEqual(anaPosBefore);

  // Um post-it apagado logo depois de escrito não volta.
  // Antes de colocar, o post-it anda com o ponteiro, e bia vê onde ana está escolhendo; Esc desiste sem fechar o quadro.
  const greenNote = anaDialog.getByRole("button", { name: "Novo post-it (verde)" });
  await greenNote.click();
  await expect(anaDialog).toContainText("Clique no quadro para colocar o post-it.");
  const board = (await ana.locator(".board-surface").boundingBox())!;
  await ana.mouse.move(board.x + board.width * 0.2, board.y + board.height * 0.7, { steps: 5 });
  const carried = biaDialog.locator(".board-note-carried.wf-p-verde");
  await expect(carried).toBeVisible();
  await expect(biaDialog.locator(".board-cursor")).toHaveText("ana");
  await expect.poll(() => carried.evaluate((el) => Math.abs(Number.parseFloat((el as HTMLElement).style.left) - 13.75))).toBeLessThan(1);
  await ana.keyboard.press("Escape");
  await expect(anaDialog).toBeVisible();
  for (const page of [ana, bia]) {
    await expect(page.locator(".board-note-carried")).toHaveCount(0);
    await expect(page.locator(".board-note")).toHaveCount(1);
  }
  await placeNote(ana, "verde", [0.2, 0.7]);
  await expect(biaDialog.locator(".board-note-carried")).toHaveCount(0);
  await expect(biaDialog.locator(".board-note")).toHaveCount(2);
  await anaEditor.fill("rascunho");
  await ana.keyboard.press("Escape");
  await expect(anaEditor).toHaveCount(0);
  await anaDialog.locator(".board-note.is-selected").press("Delete");
  await expect(anaDialog.locator(".board-note")).toHaveCount(1);
  await expect(biaDialog.locator(".board-note-body")).toHaveText(["Pauta da sprint"]);

  // Ana desenha com a caneta: pixels reais aparecem na camada estática de ana e de bia.
  await anaDialog.getByRole("button", { name: "Caneta", exact: true }).click();
  await drawLine(ana, [0.18, 0.25], [0.42, 0.72]);
  await expect.poll(() => drawnPixels(ana)).toBeGreaterThan(20);
  await expect.poll(() => drawnPixels(bia)).toBeGreaterThan(20);

  // Ana desfaz o traço com Ctrl+Z: os pixels somem nos dois.
  await ana.keyboard.press("Control+z");
  await expect.poll(() => drawnPixels(ana)).toBe(0);
  await expect.poll(() => drawnPixels(bia)).toBe(0);

  // Ana desenha outro traço (vermelho) para testar persistência ao abrir/fechar a porta e exportação PNG.
  await anaDialog.getByRole("button", { name: "Caneta (vermelho)" }).click();
  await drawLine(ana, [0.55, 0.2], [0.85, 0.68]);
  await expect.poll(() => drawnPixels(ana)).toBeGreaterThan(20);
  await expect.poll(() => drawnPixels(bia)).toBeGreaterThan(20);

  // Bia vê o ponteiro de ana, com o nome, no mesmo ponto do quadro; ele some quando ana tira o mouse. Ana não vê o próprio.
  const surface = (await ana.locator(".board-surface").boundingBox())!;
  await ana.mouse.move(surface.x + surface.width * 0.25, surface.y + surface.height * 0.5, { steps: 5 });
  await expect(biaDialog.locator(".board-cursor")).toHaveText("ana");
  const cursorAt = () => bia.locator(".board-cursor").evaluate((el) => [(el as HTMLElement).style.left, (el as HTMLElement).style.top].map(Number.parseFloat));
  await expect.poll(async () => Math.abs((await cursorAt())[0]! - 25)).toBeLessThan(1);
  await expect.poll(async () => Math.abs((await cursorAt())[1]! - 50)).toBeLessThan(1);
  await expect(anaDialog.locator(".board-cursor").filter({ hasText: "ana" })).toHaveCount(0);
  await ana.mouse.move(5, 5);
  await expect(biaDialog.locator(".board-cursor")).toHaveCount(0);

  // Borracha: tira só o pedaço por onde passa, nas duas telas, e Ctrl+Z traz de volta.
  const midOfLine: [number, number] = [0.7, 0.44];
  const nearStart: [number, number] = [0.57, 0.232];
  for (const page of [ana, bia]) await expect.poll(() => inkAt(page, midOfLine)).toBe(true);
  await anaDialog.getByRole("button", { name: "Borracha", exact: true }).click();
  await anaDialog.getByRole("button", { name: "Tamanho (Grosso)", exact: true }).click();
  await drawLine(ana, [0.7, 0.3], [0.7, 0.58]);
  for (const page of [ana, bia]) {
    await expect.poll(() => inkAt(page, midOfLine)).toBe(false);
    expect(await inkAt(page, nearStart)).toBe(true);
  }
  await ana.keyboard.press("Control+z");
  for (const page of [ana, bia]) await expect.poll(() => inkAt(page, midOfLine)).toBe(true);

  // Caneta mais grossa pinta mais.
  const thin = await drawnPixels(ana);
  await anaDialog.getByRole("button", { name: "Caneta (vermelho)" }).click();
  await anaDialog.getByRole("button", { name: "Tamanho (Muito grosso)", exact: true }).click();
  await drawLine(ana, [0.55, 0.2], [0.85, 0.68]);
  await expect.poll(() => drawnPixels(ana)).toBeGreaterThan(thin * 2);
  await expect.poll(() => drawnPixels(bia)).toBeGreaterThan(thin * 2);

  // Ana salva o PNG pela ponte do app: arquivo válido de 3200×1800.
  await anaDialog.getByRole("button", { name: "Salvar imagem", exact: true }).click();
  await expect.poll(() => existsSync(savedPng)).toBe(true);
  const png = readFileSync(savedPng);
  expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(png.readUInt32BE(16)).toBe(3200);
  expect(png.readUInt32BE(20)).toBe(1800);

  // Ana fecha o quadro (Esc), inicia reunião e fecha a sala: bia (com o quadro aberto) recebe o reservado em branco.
  await ana.keyboard.press("Escape");
  await expect(anaDialog).toHaveCount(0);
  await button(ana, "Iniciar reunião").click();
  await button(ana, "Fechar a sala").click();

  await expect(biaDialog).toContainText("Só desta reunião: some quando a porta abrir ou a reunião acabar.");
  await expect(biaDialog.locator(".board-note")).toHaveCount(0);
  await expect.poll(() => drawnPixels(bia)).toBe(0);

  // Bia escreve um post-it no quadro reservado.
  await placeNote(bia, "rosa", [0.5, 0.5]);
  const biaSecretEditor = biaDialog.locator("textarea.board-note-editor");
  await expect(biaSecretEditor).toBeFocused();
  await biaSecretEditor.fill("Assunto reservado");
  await bia.keyboard.press("Escape");
  await expect(biaDialog.locator(".board-note-body")).toContainText("Assunto reservado");

  // Ana abre a porta: a faixa pede confirmação inline (sem confirm()), e ao confirmar o quadro da sala volta intacto.
  await button(ana, "Abrir a sala").click();
  const anaBar = ana.getByRole("group", { name: "Reunião", exact: true });
  await expect(anaBar).toContainText("O quadro desta reunião será apagado.");
  await anaBar.getByRole("button", { name: "Abrir a sala", exact: true }).click();

  await expect(biaDialog).toContainText("Todos na sala veem e mexem.");
  await expect(biaDialog.locator(".board-note-body")).toContainText("Pauta da sprint");
  await expect(biaDialog.locator(".board-note-body")).not.toContainText("Assunto reservado");
  await expect.poll(() => drawnPixels(bia)).toBeGreaterThan(20);

  // Ana limpa o quadro: ele esvazia nas duas telas, e só bia recebe o aviso de quem limpou.
  if (!(await anaDialog.isVisible())) await button(ana, "Quadro").click();
  await anaDialog.getByRole("button", { name: "Limpar quadro", exact: true }).click();
  await anaDialog.getByRole("button", { name: "Limpar", exact: true }).click();
  await expect(biaDialog.locator(".board-toast")).toHaveText("ana limpou o quadro");
  for (const page of [ana, bia]) {
    await expect(page.locator(".board-note")).toHaveCount(0);
    await expect.poll(() => drawnPixels(page)).toBe(0);
  }
  await expect(anaDialog.locator(".board-toast")).toHaveCount(0);

  // Bia começa a andar para fora da sala (até caio) e abre o quadro no caminho: ao sair da sala, o quadro fecha sozinho.
  await bia.keyboard.press("Escape");
  await expect(biaDialog).toHaveCount(0);
  await bia.locator(".office-online").click();
  await bia.locator(".people-list").getByText("caio").click();
  await button(bia, "Quadro").click();
  await expect(biaDialog).toBeVisible();
  await expect(biaDialog).toHaveCount(0, { timeout: 15_000 });
  await expect(button(bia, "Quadro")).toHaveCount(0);
});
