import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { LEGACY, type Appearance } from "@workforces/protocol";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

/** Os resumos das 12 pessoas da referência (people-legacy.png); o teste de unidade do cliente confere que eles batem com ela. */
const EXPECTED = JSON.parse(readFileSync(new URL("../../client/test/fixtures/people-legacy-digests.json", import.meta.url), "utf8")) as string[];

// A montagem no navegador (#21): as peças lidas pelo Chromium do app e montadas na página dão os mesmos pixels da referência.
test("a página monta as pessoas com os mesmos pixels da referência", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  const digests = await page.evaluate(
    (appearances) =>
      (appearances as Appearance[]).map((appearance) =>
        (window as unknown as { __workforces: { sheetDigest(appearance: Appearance): string } }).__workforces.sheetDigest(appearance),
      ),
    [...LEGACY] as Appearance[],
  );
  expect(digests).toEqual(EXPECTED);
});
