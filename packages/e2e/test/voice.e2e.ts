import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { startOffice, stays, waitArrived, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeEach(async () => {
  office = await startOffice();
});
test.afterEach(async () => {
  await office?.stop();
});

type Hooks = {
  __wfVoice: { sent(): number; received(): number; peak(): number; micOpen(): boolean; clear(): void };
  __workforces: { voiceMarkOf(name: string): string | null };
};
const voice = (page: Page) =>
  page.evaluate(() => {
    const hook = (window as unknown as Hooks).__wfVoice;
    return { sent: hook.sent(), received: hook.received(), heard: hook.peak() > 0.005, micOpen: hook.micOpen() };
  });
const clear = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__wfVoice.clear());
const markOf = (page: Page, name: string) => page.evaluate((who) => (window as unknown as Hooks).__workforces.voiceMarkOf(who), name);
const bar = (page: Page) => page.getByRole("group", { name: "Voz" });

/** O microfone de mentira apita uma vez por segundo: ouvir é receber pacotes e tocar som de fato. */
async function hears(page: Page): Promise<void> {
  await clear(page);
  await expect.poll(async () => (await voice(page)).received, { message: "não chegou pacote" }).toBeGreaterThan(10);
  await expect.poll(async () => (await voice(page)).heard, { message: "chegou pacote, mas não tocou som" }).toBe(true);
}
/** Nada chega: a voz nem sai do servidor para quem não pode ouvir. */
async function hearsNothing(page: Page): Promise<void> {
  await page.waitForTimeout(500); // o que já estava a caminho
  await clear(page);
  await stays(async () => (await voice(page)).received, 0, 1_500);
}

test("voz por proximidade: perto ouve, longe não, e a parede da sala de reunião isola (#89)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));
  await expect(bar(anaPage)).toBeVisible();

  // 1. Sem a tecla, o microfone nem abre; com ela, bia ouve e vê quem fala.
  expect(await voice(anaPage)).toMatchObject({ sent: 0, micOpen: false });
  await anaPage.keyboard.down("v");
  await hears(biaPage);
  await expect.poll(() => markOf(biaPage, "ana")).toBe("speaking");
  await biaPage.locator(".office-online").click();
  await expect(biaPage.locator(".person-voice.is-speaking")).toBeVisible();
  await anaPage.screenshot({ path: "test-results/voz-falando.png" });
  await biaPage.screenshot({ path: "test-results/voz-lista.png" });

  // 2. Silenciada só para bia: nada toca, e volta ao desfazer.
  await biaPage.getByRole("button", { name: "Mutar ana para você" }).click();
  await biaPage.waitForTimeout(500);
  await clear(biaPage);
  await stays(async () => (await voice(biaPage)).heard, false, 1_500);
  await biaPage.getByRole("button", { name: "Desmutar ana" }).click();
  await hears(biaPage);
  await biaPage.locator(".office-online").click();

  // 3. Longe (240 px), nada chega.
  const { spawn } = office.map;
  await walkTo(biaPage, { x: 530, y: spawn.y });
  await waitArrived(anaPage, "bia", { x: 530, y: spawn.y });
  await hearsNothing(biaPage);

  // 4. Dentro da sala, ana do lado de fora, pertinho da parede: nada. Com as duas dentro, ouve.
  await walkTo(biaPage, { x: 528, y: 470 }, ["y"]);
  await walkTo(biaPage, { x: 600, y: 470 });
  await anaPage.keyboard.up("v");
  await walkTo(anaPage, { x: 480, y: 470 }, ["x", "y"]);
  await anaPage.keyboard.down("v");
  await expect.poll(async () => (await voice(anaPage)).sent).toBeGreaterThan(0);
  await hearsNothing(biaPage);
  await anaPage.keyboard.up("v");
  await walkTo(anaPage, { x: 590, y: 470 });
  await anaPage.keyboard.down("v");
  await hears(biaPage);

  // 5. Solta a tecla: para de sair na hora.
  await anaPage.keyboard.up("v");
  await hearsNothing(biaPage);
  expect(await markOf(biaPage, "ana")).toBeNull();
});

test("barrinha e Configurações: mutar, trocar a tecla, microfone aberto (#89)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));
  const anaBar = bar(anaPage);

  // 1. Escrever "v" no chat não fala.
  await anaPage.getByRole("button", { name: "Chat", exact: true }).click();
  const field = anaPage.getByRole("region", { name: "Chat" }).getByRole("combobox", { name: "Mensagem" });
  await field.pressSequentially("vovo viu");
  await expect(field).toHaveValue("vovo viu");
  expect(await voice(anaPage)).toMatchObject({ sent: 0, micOpen: false });
  await field.fill("");
  await field.press("Escape");

  // 2. Microfone mutado: a tecla não vale, e bia vê a marca.
  await anaBar.getByRole("button", { name: "Mutar microfone" }).click();
  await expect.poll(() => markOf(biaPage, "ana")).toBe("muted");
  await anaPage.keyboard.down("v");
  await stays(async () => (await voice(anaPage)).sent, 0, 1_000);
  await anaPage.keyboard.up("v");
  await anaBar.getByRole("button", { name: "Desmutar microfone" }).click();
  await expect.poll(() => markOf(biaPage, "ana")).toBeNull();

  // 3. Headset mutado: bia não ouve nem recebe, e o microfone dela vai junto.
  await bar(biaPage).getByRole("button", { name: "Mutar todos" }).click();
  await expect.poll(() => markOf(anaPage, "bia")).toBe("deaf");
  await expect(bar(biaPage).getByRole("button", { name: "Desmutar microfone" })).toBeVisible();
  await biaPage.screenshot({ path: "test-results/voz-mutada.png" });
  await anaPage.keyboard.down("v");
  await expect.poll(async () => (await voice(anaPage)).sent).toBeGreaterThan(0);
  await hearsNothing(biaPage);
  await bar(biaPage).getByRole("button", { name: "Desmutar todos" }).click();
  await hears(biaPage);
  await anaPage.keyboard.up("v");

  // 4. Trocar a tecla: W (anda) é recusada, G vale, V deixa de valer.
  await anaPage.keyboard.press("Escape");
  await anaPage.getByRole("button", { name: "Configurações", exact: true }).click();
  await anaPage.getByRole("button", { name: "Configurações de voz" }).click();
  await anaPage.getByRole("button", { name: "Trocar a tecla de falar" }).click();
  await anaPage.keyboard.press("w");
  await expect(anaPage.getByText("Essa tecla já tem outro uso.")).toBeVisible();
  await anaPage.keyboard.press("g");
  await expect(anaPage.locator(".voice-kbd")).toHaveText("G");
  // O teste do microfone mexe a barra e não manda nada.
  await clear(anaPage);
  await anaPage.getByRole("button", { name: "Testar microfone" }).click();
  await expect.poll(() => anaPage.locator(".voice-meter").evaluate((meter) => parseInt((meter as HTMLElement).style.getPropertyValue("--nivel") || "0", 10)), { intervals: [50] }).toBeGreaterThan(5); // o apito é curto: consultar a cada 1 s cairia sempre no silêncio
  await anaPage.screenshot({ path: "test-results/voz-configuracoes.png" });
  await anaPage.getByRole("button", { name: "Parar teste" }).click();
  expect((await voice(anaPage)).sent).toBe(0);
  for (let i = 0; i < 3; i++) await anaPage.keyboard.press("Escape");
  await anaPage.keyboard.down("v");
  await stays(async () => (await voice(anaPage)).sent, 0, 1_000);
  await anaPage.keyboard.up("v");
  await anaPage.keyboard.down("g");
  await hears(biaPage);
  await anaPage.keyboard.up("g");

  // 5. Microfone aberto: começa mutado, e desmutado fala sem tecla.
  await anaPage.keyboard.press("Escape");
  await anaPage.getByRole("button", { name: "Configurações", exact: true }).click();
  await anaPage.getByRole("button", { name: "Configurações de voz" }).click();
  await anaPage.getByRole("radio", { name: "Microfone aberto" }).check();
  for (let i = 0; i < 3; i++) await anaPage.keyboard.press("Escape");
  await hearsNothing(biaPage);
  await anaBar.getByRole("button", { name: "Desmutar microfone" }).click();
  await hears(biaPage);
  await anaBar.getByRole("button", { name: "Mutar microfone" }).click();
  await expect.poll(async () => (await voice(anaPage)).micOpen).toBe(false);
  await hearsNothing(biaPage);
});

const RATE = 48_000;
/** 3 s só de chiado de fundo e 3 s de "aaa" por cima dele (harmônicos de 130 Hz com os formantes da vogal). */
function writeVoiceWav(path: string): void {
  const formants = [[700, 90, 1], [1220, 110, 0.5], [2600, 160, 0.2]] as const;
  const harmonics = Array.from({ length: 37 }, (_, i) => 130 * (i + 1)).map((f) => ({ f, gain: 0.02 + formants.reduce((sum, [center, width, gain]) => sum + gain / (1 + ((f - center) / width) ** 2), 0) }));
  const total = harmonics.reduce((sum, { gain }) => sum + gain, 0);
  let seed = 1;
  const noise = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647 - 0.5;
  const samples = Int16Array.from({ length: RATE * 6 }, (_, i) => {
    const voiced = i < RATE * 3 ? 0 : harmonics.reduce((sum, { f, gain }) => sum + gain * Math.sin((2 * Math.PI * f * i) / RATE), 0) / total;
    return (voiced + noise() * 0.06) * 32_767;
  });
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.byteLength, 40);
  writeFileSync(path, Buffer.concat([header, Buffer.from(samples.buffer)]));
}

/** O trecho mais baixo e o mais alto do que a página tocou, numa volta inteira do som. */
async function loudness(page: Page): Promise<{ quietest: number; loudest: number }> {
  const peaks: number[] = [];
  for (let i = 0; i < 24; i++) {
    await clear(page);
    await page.waitForTimeout(300);
    peaks.push(await page.evaluate(() => (window as unknown as Hooks).__wfVoice.peak()));
  }
  return { quietest: Math.min(...peaks), loudest: Math.max(...peaks) };
}

test("redução de ruído: ligada, cala o chiado e deixa a voz; desligada nas Configurações, o chiado passa (#89)", async ({}, info) => {
  const wav = info.outputPath("voz.wav");
  writeVoiceWav(wav);
  const anaPage = await office.login(await office.account("ana"), undefined, undefined, { micFile: wav });
  const biaPage = await office.login(await office.account("bia"));
  await anaPage.keyboard.down("v");
  await hears(biaPage);
  const on = await loudness(biaPage);
  await anaPage.keyboard.up("v");

  await anaPage.keyboard.press("Escape");
  await anaPage.getByRole("button", { name: "Configurações", exact: true }).click();
  await anaPage.getByRole("button", { name: "Configurações de voz" }).click();
  const toggle = anaPage.getByRole("checkbox", { name: "Redução de ruído" });
  await expect(toggle).toBeChecked();
  await anaPage.screenshot({ path: "test-results/voz-reducao-de-ruido.png" });
  await toggle.uncheck();
  for (let i = 0; i < 3; i++) await anaPage.keyboard.press("Escape");
  await anaPage.keyboard.down("v");
  await hears(biaPage);
  const off = await loudness(biaPage);
  await anaPage.keyboard.up("v");

  console.log("redução de ruído", JSON.stringify({ on, off }));
  expect(on.loudest).toBeGreaterThan(0.1);
  expect(off.quietest).toBeGreaterThan(0.01);
  expect(on.quietest).toBeLessThan(off.quietest / 4);
});
