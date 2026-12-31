import { expect, type Locator, type Page } from "@playwright/test";

export const GRID = { cols: 100, rows: 30 };
/** Um terminal enorme: nem a menor letra cabe no painel, e a grade inteira encolhe. */
export const HUGE = { cols: 220, rows: 70 };

export const ownPanel = (page: Page) => page.getByRole("region", { name: "Meus agentes" });
export const rows = (panel: Locator) => panel.locator(".xterm-rows");

export async function openOwn(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Meus agentes" }).click();
  await expect(ownPanel(page)).toContainText("agente de brinquedo");
  await settled(ownPanel(page));
  return ownPanel(page);
}

/**
 * Espera o terminal parar no lugar: o painel entra deslizando, e a caixa se ajusta quando a letra carrega. Numa máquina lenta
 * o texto aparece antes disso, e um ponto medido ali já é de outra célula na hora do clique.
 */
export async function settled(panel: Locator): Promise<void> {
  await panel.evaluate(async (element) => {
    await document.fonts.ready;
    let last = "";
    let since = performance.now();
    while (performance.now() - since < 250) {
      await new Promise((next) => requestAnimationFrame(next));
      const box = element.querySelector(".xterm-screen")?.getBoundingClientRect();
      const now = box ? [box.left, box.top, box.width, box.height].join() : "";
      if (now === last) continue;
      last = now;
      since = performance.now();
    }
  });
}

export async function command(page: Page, panel: Locator, text: string): Promise<void> {
  await panel.locator(".xterm").click();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

/** O meio de uma célula (a partir de 0) do terminal que está no painel, como ele aparece na janela. */
export async function cellPoint(panel: Locator, grid: { cols: number; rows: number }, col: number, row: number): Promise<{ x: number; y: number }> {
  const box = (await panel.locator(".xterm-screen").boundingBox())!;
  return { x: box.x + ((col + 0.5) * box.width) / grid.cols, y: box.y + ((row + 0.5) * box.height) / grid.rows };
}

export async function clickCell(page: Page, panel: Locator, grid: { cols: number; rows: number }, col: number, row: number): Promise<void> {
  const { x, y } = await cellPoint(panel, grid, col, row);
  await page.mouse.click(x, y);
}

/** Toques da roda com o mouse no meio do terminal; negativo = para cima. */
export async function wheel(page: Page, panel: Locator, notches: number): Promise<void> {
  const box = (await panel.locator(".xterm-screen").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < Math.abs(notches); i++) await page.mouse.wheel(0, Math.sign(notches) * 100);
}

/** Arrasta de uma célula a outra da mesma linha, as duas incluídas; `hold` roda antes de soltar o botão. */
export async function dragCells(page: Page, panel: Locator, grid: { cols: number; rows: number }, row: number, from: number, to: number, hold?: () => Promise<void>): Promise<void> {
  // Perto das bordas de fora das duas pontas: a seleção arredonda na metade da célula.
  const start = await cellPoint(panel, grid, from - 0.4, row);
  const end = await cellPoint(panel, grid, to + 0.4, row);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, start.y);
  await page.mouse.move(end.x, end.y);
  await hold?.();
  await page.mouse.up();
}

type CopiesWindow = Window & { __copies: string[] };

/** Troca a escrita na área de transferência por uma lista na página: o teste não mexe na de quem usa o computador. */
export async function recordCopies(page: Page): Promise<{ all: () => Promise<string[]>; expectLast: (text: string | RegExp) => Promise<void> }> {
  await page.evaluate(() => {
    const target = window as unknown as CopiesWindow;
    target.__copies = [];
    Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: async (text: string) => void target.__copies.push(text) });
  });
  const all = () => page.evaluate(() => (window as unknown as CopiesWindow).__copies);
  return {
    all,
    expectLast: async (text) => {
      const last = expect.poll(async () => (await all()).at(-1) ?? "");
      await (typeof text === "string" ? last.toBe(text) : last.toMatch(text));
    },
  };
}
