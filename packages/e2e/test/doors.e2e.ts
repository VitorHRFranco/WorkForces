import { expect, test, type Page } from "@playwright/test";
import { startOffice, stays, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { doors(): { id: string; open: boolean; closed: boolean }[] } };
const openDoors = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.doors().filter((door) => door.open).map((door) => door.id));

test("as portas abrem para quem chega e encostam depois, também na tela dos outros (#121)", async () => {
  const ana = await office.login(await office.account("ana"));
  const bia = await office.login(await office.account("bia"));
  await expect.poll(() => openDoors(ana)).toEqual([]);

  await walkTo(ana, { x: 535, y: 304 });
  await walkTo(ana, { x: 535, y: 480 }, ["y", "x"]);
  await expect.poll(() => openDoors(ana)).toEqual(["porta-reuniao"]);
  await expect.poll(() => openDoors(bia)).toEqual(["porta-reuniao"]);

  // Entra pela porta: ela não barra a passagem, e encosta quando a pessoa se afasta.
  await walkTo(ana, { x: 596, y: 410 });
  await walkTo(ana, { x: 680, y: 410 });
  await expect.poll(() => openDoors(ana)).toEqual([]);
  await expect.poll(() => openDoors(bia)).toEqual([]);

  // Da sala ao lounge pela porta de cima, e do lounge ao salão pela do lado.
  await walkTo(ana, { x: 750, y: 410 });
  await walkTo(ana, { x: 750, y: 340 });
  await expect.poll(() => openDoors(bia)).toEqual(["porta-lounge-reuniao"]);
  await walkTo(ana, { x: 750, y: 230 });
  await expect.poll(() => openDoors(bia)).toEqual([]);
  await stays(() => openDoors(ana), [], 300);
});
