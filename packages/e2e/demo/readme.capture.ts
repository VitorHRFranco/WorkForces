import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { deskSeat, deskSpot, startOffice, walkTo, type Office } from "../test/support/office.js";

/** Os quadros vão para packages/e2e/demo-frames; tools/demo/make_gif.py monta o GIF a partir deles. */
const FRAMES = fileURLToPath(new URL("../demo-frames", import.meta.url));
const DEMO_AGENT = fileURLToPath(new URL("./demo-agent.mjs", import.meta.url));
/** Todo quadro que o app desenha: sem GPU ele já desenha poucos por segundo. */
const EVERY_NTH_FRAME = 1;
/** O último quadro fica parado um pouco: o GIF pausa no fim antes de recomeçar. */
const LAST_FRAME_MS = 3_000;

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

test("grava a demonstração do README", async () => {
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  // Larga o bastante para o mapa aparecer ao lado do painel do terminal (760 px).
  const anaPage = await office.login(ana, { width: 1280, height: 720 });
  // Gravando num PC de alguém: a janela vai para o monitor que não é o principal (se houver), para não atrapalhar quem usa o
  // principal. O screencast pega o conteúdo da página, mesmo que a janela passe da largura desse monitor.
  await office.appFor(anaPage).evaluate(({ BrowserWindow, screen }) => {
    const other = screen.getAllDisplays().find((display) => display.id !== screen.getPrimaryDisplay().id);
    const win = BrowserWindow.getAllWindows()[0];
    if (other && win) win.setPosition(other.workArea.x + 20, other.workArea.y + 20);
  });
  // A bia não abre o app: só a conexão. Um app a menos desenhando o jogo deixa a gravação fluida.
  const biaOnline = await office.connect(bia);
  biaOnline.move(deskSeat(office.map, "mesa-2")); // sentada na mesa dela
  // Pasta "shop" (o rótulo do robô) e um terminal estreito, para a letra caber maior no painel.
  await office.startAgent(bia, DEMO_AGENT, { project: "shop", cols: 64, rows: 20 });
  // O README principal é em inglês (#41): o login do teste é em português, e o app troca de idioma ao vivo antes de gravar.
  await anaPage.evaluate(() => (window as unknown as { workforces: { language: { set(lang: "en"): Promise<unknown> } } }).workforces.language.set("en"));
  await anaPage.waitForTimeout(2_500); // o robô da bia aparece e começa a trabalhar

  // Esperas curtas: o GIF também toca acelerado (WF_GIF_SPEED no workflow).
  const recorder = await record(anaPage);
  await anaPage.waitForTimeout(300);
  await walkTo(anaPage, deskSpot(office.map, "mesa-2"));
  await expect(anaPage.getByRole("region", { name: "Desk terminal" })).toBeVisible();
  await anaPage.waitForTimeout(3_500);
  // Enter abre o chat (o painel cobre parte da caixa: clicar nela não daria).
  await anaPage.keyboard.press("Enter");
  await anaPage.keyboard.type("nice one, bia!", { delay: 30 });
  await anaPage.keyboard.press("Enter");
  await anaPage.waitForTimeout(400);
  biaOnline.chat("thanks! shipping costs are next");
  await anaPage.waitForTimeout(1_200);
  const count = await recorder.stop();
  expect(count).toBeGreaterThan(0);
  console.log(`${count} quadros em ${FRAMES}`);
});

/**
 * Grava a página pelo screencast do Chromium do app (quadros mandados pelo próprio Chromium, com a hora de cada um) até
 * `stop()`; timing.json guarda quanto cada quadro dura.
 */
async function record(page: Page) {
  rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const taken: { file: string; at: number }[] = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = `${String(taken.length).padStart(4, "0")}.png`;
    writeFileSync(join(FRAMES, file), Buffer.from(data, "base64"));
    taken.push({ file, at: (metadata.timestamp ?? Date.now() / 1000) * 1000 });
    void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: EVERY_NTH_FRAME });
  return {
    async stop(): Promise<number> {
      await cdp.send("Page.stopScreencast");
      await cdp.detach();
      const timing = taken.map((frame, i) => ({ file: frame.file, ms: Math.round(i + 1 < taken.length ? taken[i + 1]!.at - frame.at : LAST_FRAME_MS) }));
      writeFileSync(join(FRAMES, "timing.json"), JSON.stringify(timing));
      return taken.length;
    },
  };
}
