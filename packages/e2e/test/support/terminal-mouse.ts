import type { Locator, Page } from "@playwright/test";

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
