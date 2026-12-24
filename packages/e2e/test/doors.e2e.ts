import { expect, test, type Page } from "@playwright/test";
import { startOffice, stays, walkTo, walkToMeetingDoor, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { doors(): { id: string; open: boolean; closed: boolean; way: string }[] } };
const openDoors = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.doors().filter((door) => door.open).map((door) => door.id));
const wayOf = (page: Page, id: string) => page.evaluate((which) => (window as unknown as Hook).__workforces.doors().find((door) => door.id === which)?.way, id);

test("as portas abrem para quem chega e encostam depois, também na tela dos outros (#121)", async () => {
  const ana = await office.login(await office.account("ana"));
  const bia = await office.login(await office.account("bia"));
  await expect.poll(() => openDoors(ana)).toEqual([]);

  // Do corredor à sala: a porta só abre na soleira, para dentro, não barra a passagem e encosta depois.
  await walkToMeetingDoor(ana);
  await stays(() => openDoors(ana), [], 300);
  await walkTo(ana, { x: 992, y: 384 }, ["y"]);
  await expect.poll(() => openDoors(ana)).toEqual(["porta-reuniao"]);
  await expect.poll(() => openDoors(bia)).toEqual(["porta-reuniao"]);
  expect(await wayOf(bia, "porta-reuniao")).toBe("up");
  await walkTo(ana, { x: 992, y: 262 }, ["y"]);
  await expect.poll(() => openDoors(ana)).toEqual([]);
  await expect.poll(() => openDoors(bia)).toEqual([]);

  // De dentro, abre para fora.
  await walkTo(ana, { x: 992, y: 356 }, ["y"]);
  await expect.poll(() => openDoors(bia)).toEqual(["porta-reuniao"]);
  expect(await wayOf(bia, "porta-reuniao")).toBe("down");

  // E pelo corredor até o lounge.
  await walkTo(ana, { x: 992, y: 416 }, ["y"]);
  await walkTo(ana, { x: 736, y: 416 }, ["x"]);
  await expect.poll(() => openDoors(bia)).toEqual([]);
  await walkTo(ana, { x: 736, y: 384 }, ["y"]);
  await expect.poll(() => openDoors(bia)).toEqual(["porta-lounge"]);
  expect(await wayOf(bia, "porta-lounge")).toBe("up");
  await walkTo(ana, { x: 736, y: 240 }, ["y"]);
  await expect.poll(() => openDoors(bia)).toEqual([]);
  await stays(() => openDoors(ana), [], 300);
});
