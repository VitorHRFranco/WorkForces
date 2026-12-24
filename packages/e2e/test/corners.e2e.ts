import { expect, test, type Page } from "@playwright/test";
import { enterMeetingRoom, startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

const at = (page: Page) => page.evaluate(() => (window as unknown as { __workforces: { position(): { x: number; y: number } } }).__workforces.position());

test("no canto da sala, empurrar o vaso na diagonal não leva para dentro da parede", async () => {
  const ana = await office.login(await office.account("ana"));
  await enterMeetingRoom(ana, 880);
  const hold = async (...keys: string[]) => {
    for (const key of keys) await ana.keyboard.down(key);
    await ana.waitForTimeout(600);
    for (const key of keys) await ana.keyboard.up(key);
  };
  // Encostada na parede de baixo e no vaso, que fica à esquerda.
  await hold("s");
  await hold("a");
  await expect.poll(() => at(ana)).toEqual({ x: 864, y: 288 });
  await hold("a", "s");
  expect(await at(ana)).toEqual({ x: 864, y: 288 });
  await hold("a", "w");
  expect((await at(ana)).y).toBeLessThan(288);
});
