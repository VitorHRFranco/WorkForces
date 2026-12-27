import { expect, test, type Page } from "@playwright/test";
import { startOffice, walkTo } from "./support/office.js";

type Hook = { __wfMusic: { state(): { track: string | null; at: number; gain: number } } };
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
