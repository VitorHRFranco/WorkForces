import { expect, test, type Page } from "@playwright/test";
import type { AppBridge } from "@workforces/protocol";
import { deskSpot, enterMeetingRoom, openToyWindow, startOffice, stays, TOY_COLOR, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeEach(async () => {
  office = await startOffice({ admins: ["ana"] });
});
test.afterEach(async () => {
  await office?.stop();
});

type Hook = { __wfScreen: { sent: number; received: number; drawn: number; heard: number }; __wfVoice: { peak(): number }; __workforces: { myDeskId(): string | null } };
const counts = (page: Page) => page.evaluate(() => ({ ...(window as unknown as Hook).__wfScreen }));
/** Quanto da imagem à vista tem a cor da janela de brinquedo, de 0 a 1. */
const toyColor = (page: Page) =>
  page.evaluate(([r, g, b]) => {
    const canvas = document.querySelector<HTMLCanvasElement>("canvas.screen-image");
    if (!canvas?.checkVisibility() || canvas.width === 0) return 0;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let same = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i]! - r) + Math.abs(data[i + 1]! - g) + Math.abs(data[i + 2]! - b) < 40) same++;
    return same / (data.length / 4);
  }, TOY_COLOR);
const seesToy = (page: Page) => expect.poll(() => toyColor(page), { timeout: 15_000 }).toBeGreaterThan(0.1);
const button = (page: Page, name: string) => page.getByRole("group", { name: "Voz" }).getByRole("button", { name, exact: true });
/** O botão verde, com a própria tela no ar. */
const LIVE = "Trocar ou parar a tela";
const panel = (page: Page) => page.getByRole("region", { name: "Tela de ana" });
/** O quadro cinza do canto, antes de a pessoa assistir. */
const invite = (page: Page) => panel(page).getByRole("button", { name: "Assistir à transmissão de ana" });
const watch = (page: Page) => invite(page).click();
const picture = (page: Page) => panel(page).getByRole("button", { name: "Clique duas vezes para abrir em tela cheia" });
const isFull = (page: Page) => page.evaluate(() => document.fullscreenElement !== null);

/** O getUserMedia antigo do Chromium também captura a tela, e sem abrir a faixa. */
const captureAround = (page: Page) =>
  page.evaluate(async () => {
    const { screen } = (window as unknown as { workforces: AppBridge }).workforces;
    const [source] = await screen.sources();
    await screen.choose(source!.id, false);
    const old = { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: source!.id } } as unknown as MediaTrackConstraints;
    return navigator.mediaDevices.getUserMedia({ video: old }).then(() => "capturou", () => "negado");
  });

/** A captura de verdade, com um apito no lugar do som do computador: ele não toca em ana, só vai para quem assiste. */
const addTone = (page: Page) =>
  page.evaluate(() => {
    const { mediaDevices } = navigator;
    const real = mediaDevices.getDisplayMedia.bind(mediaDevices);
    mediaDevices.getDisplayMedia = async (options) => {
      const stream = await real(options);
      const context = new AudioContext({ sampleRate: 48_000 });
      const tone = context.createOscillator();
      const out = context.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      stream.addTrack(out.stream.getAudioTracks()[0]!);
      return stream;
    };
  });
const peak = (page: Page) => page.evaluate(() => (window as unknown as Hook).__wfVoice.peak());

type Toy = Awaited<ReturnType<typeof openToyWindow>>;

async function share(page: Page, toy: Toy, { sound = false } = {}): Promise<void> {
  await button(page, "Compartilhar tela").click();
  const dialog = page.getByRole("dialog", { name: "Compartilhar a tela" });
  const warning = dialog.getByText("Senhas e tokens que aparecerem na tela não são escondidos. Prefira uma janela à tela inteira.");
  await expect(warning).toBeHidden();
  await dialog.getByRole("button", { name: "Aviso" }).hover();
  await expect(warning).toBeVisible();
  // Cada aba só mostra o que é dela.
  await expect(dialog.getByRole("tab", { name: "Aplicativos" })).toHaveAttribute("aria-selected", "true");
  await dialog.getByRole("tab", { name: toy.wholeScreen ? "Aplicativos" : "Tela inteira" }).click();
  await expect(dialog.getByRole("button", { name: toy.choice })).toHaveCount(0);
  await dialog.getByRole("tab", { name: toy.wholeScreen ? "Tela inteira" : "Aplicativos" }).click();
  const box = dialog.getByRole("checkbox", { name: "Transmitir o som do computador" });
  await expect(box).not.toBeChecked();
  // Só o Windows tem o som sem o do próprio app.
  if (process.platform !== "win32") await expect(box).toBeDisabled();
  else if (sound) await box.check();
  await expect(dialog.getByRole("button", { name: "Compartilhar", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: toy.choice }).click();
  await dialog.getByRole("button", { name: "Compartilhar", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, LIVE)).toBeVisible();
}

/** A faixa por cima de tudo é outra janela do app de quem compartilha. */
async function strip(page: Page): Promise<Page> {
  const find = () => office.appFor(page).windows().find((one) => one.url().includes("sharing.html"));
  await expect.poll(() => find() !== undefined).toBe(true);
  return find()!;
}

test("na sala: quem entra depois pede para assistir, abre em tela cheia, para, e a tela some quando ana para ou sai (#118)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));
  const toy = await openToyWindow(office, anaPage);
  try {
    // No corredor o botão diz por que não dá, também num clique.
    const barred = button(anaPage, "Apenas na sua mesa/Sala de reunião");
    await expect(barred).toHaveAttribute("aria-disabled", "true");
    await barred.click({ force: true });
    await expect(barred.locator(".screen-tip")).toBeVisible();
    await expect(anaPage.getByRole("dialog")).toHaveCount(0);

    await addTone(anaPage);
    await enterMeetingRoom(anaPage);
    await share(anaPage, toy);
    const anaStrip = await strip(anaPage);
    await expect(anaStrip.locator("#texto")).toHaveText("Você está compartilhando: ninguém vendo");
    // Embaixo e no meio do monitor principal, e não no centro, onde uma janela nasce.
    const spot = await office.appFor(anaPage).evaluate(({ BrowserWindow, screen }) => {
      const { x, y, width, height } = BrowserWindow.getAllWindows().find((one) => one.webContents.getURL().includes("sharing.html"))!.getBounds();
      const area = screen.getPrimaryDisplay().workArea;
      return { off: Math.abs(x + width / 2 - (area.x + area.width / 2)), below: area.y + area.height - (y + height) };
    });
    expect(spot.off).toBeLessThan(3);
    expect(spot.below).toBeGreaterThanOrEqual(0);
    expect(spot.below).toBeLessThan(30);
    // Fora da sala, bia nem fica sabendo; e sem ninguém vendo, nada é mandado.
    await stays(() => panel(biaPage).count(), 0);
    expect(await counts(biaPage)).toEqual({ sent: 0, received: 0, drawn: 0, heard: 0 });
    expect((await counts(anaPage)).sent).toBe(0);

    // Na sala, bia vê só o quadro cinza, e o convite aparece com o mouse em cima.
    await enterMeetingRoom(biaPage, 850);
    await expect(invite(biaPage)).toBeVisible();
    await expect(invite(biaPage).locator(".screen-invite")).toHaveCSS("opacity", "0");
    await stays(async () => (await counts(biaPage)).received, 0);
    await expect(anaStrip.locator("#texto")).toHaveText("Você está compartilhando: ninguém vendo");
    await biaPage.screenshot({ path: "test-results/tela-cinza.png" });
    await invite(biaPage).hover();
    await expect(invite(biaPage).locator(".screen-invite")).toHaveCSS("opacity", "1");
    await biaPage.screenshot({ path: "test-results/tela-convite.png" });
    // Dois cliques aqui só começam a assistir.
    await invite(biaPage).dblclick();
    await seesToy(biaPage);
    expect(await isFull(biaPage)).toBe(false);
    await expect(anaStrip.locator("#texto")).toHaveText("Você está compartilhando: 1 pessoa vendo");
    // O som vem junto, e toca em bia.
    await expect.poll(async () => (await counts(biaPage)).heard).toBeGreaterThan(50);
    await expect.poll(() => peak(biaPage)).toBeGreaterThan(0.1);
    await expect(button(biaPage, "ana já está compartilhando")).toHaveAttribute("aria-disabled", "true");
    await biaPage.screenshot({ path: "test-results/tela-pequena.png" });

    await picture(biaPage).dblclick();
    const full = biaPage.getByRole("dialog", { name: "Tela de ana" });
    await expect(full).toBeVisible();
    await expect.poll(() => isFull(biaPage)).toBe(true);
    // A imagem parada continua lá, sem esperar outro quadro.
    expect(await toyColor(biaPage)).toBeGreaterThan(0.1);
    await biaPage.screenshot({ path: "test-results/tela-cheia.png" });
    // Com o mouse parado os botões somem; mexer os traz de volta.
    await expect(full).toHaveClass(/is-idle/, { timeout: 8_000 });
    await biaPage.mouse.move(300, 200);
    await expect(full).not.toHaveClass(/is-idle/);
    // Esc, "Minimizar" e sair da tela cheia por fora voltam ao quadro, ainda assistindo.
    const small = async () => {
      await expect(full).toBeHidden();
      await expect.poll(() => isFull(biaPage)).toBe(false);
      await expect(picture(biaPage)).toBeVisible();
      expect(await toyColor(biaPage)).toBeGreaterThan(0.1);
    };
    await biaPage.keyboard.press("Escape");
    await small();
    // O mesmo Esc não abre a pausa.
    await stays(() => biaPage.getByRole("dialog").count(), 0);
    await picture(biaPage).dblclick();
    await expect.poll(() => isFull(biaPage)).toBe(true);
    await full.getByRole("button", { name: "Minimizar" }).click();
    await small();
    await picture(biaPage).dblclick();
    await expect.poll(() => isFull(biaPage)).toBe(true);
    await biaPage.evaluate(() => document.exitFullscreen());
    await small();

    await picture(biaPage).dblclick();
    await expect.poll(() => isFull(biaPage)).toBe(true);
    await full.getByRole("button", { name: "Parar de assistir" }).click();
    await expect(invite(biaPage)).toBeVisible();
    await expect.poll(() => isFull(biaPage)).toBe(false);
    await expect(anaStrip.locator("#texto")).toHaveText("Você está compartilhando: ninguém vendo");
    // A imagem de antes continua pintada: o que prova a volta são quadros novos.
    const { drawn, heard } = await counts(biaPage);
    await stays(async () => (await counts(biaPage)).heard, heard);
    await watch(biaPage);
    await expect.poll(async () => (await counts(biaPage)).drawn).toBeGreaterThan(drawn);
    await seesToy(biaPage);

    // A faixa fecha no próprio clique, às vezes antes de o Playwright o dar por terminado.
    await Promise.all([anaStrip.waitForEvent("close"), anaStrip.locator("#parar").click().catch(() => {})]);
    await expect(panel(biaPage)).toHaveCount(0);
    await expect(button(anaPage, "Compartilhar tela")).toBeVisible();
    await expect.poll(() => office.appFor(anaPage).windows().length).toBe(1);

    // As duas abrem a janela, e ana começa antes: a de bia fecha, com um aviso que some.
    const choosing = biaPage.getByRole("dialog", { name: "Compartilhar a tela" });
    await button(biaPage, "Compartilhar tela").click();
    await choosing.getByRole("tab", { name: toy.wholeScreen ? "Tela inteira" : "Aplicativos" }).click();
    await choosing.getByRole("button", { name: toy.choice }).click();
    // De novo, com o som de verdade onde dá.
    await share(anaPage, toy, { sound: true });
    await choosing.getByRole("button", { name: "Compartilhar", exact: true }).click();
    await expect(biaPage.getByRole("alert")).toHaveText("ana já está compartilhando");
    await expect(choosing).toBeHidden();
    await biaPage.screenshot({ path: "test-results/tela-ocupada.png" });
    await expect(biaPage.getByRole("alert")).toHaveCount(0);
    await expect(button(anaPage, LIVE)).toBeVisible();

    // Outra transmissão volta ao quadro cinza. Desta vez ana sai pela porta.
    await watch(biaPage);
    await seesToy(biaPage);
    await walkTo(anaPage, { x: 992, y: 262 }, ["x"]);
    await walkTo(anaPage, { x: 992, y: 416 }, ["y"]);
    await expect(anaPage.getByText("O compartilhamento parou: você saiu da sala.")).toBeVisible();
    await expect(panel(biaPage)).toHaveCount(0);

    // Ao contrário: ana, dona do escritório, para a tela de bia pela tela cheia, que fecha junto.
    await share(biaPage, toy);
    await walkTo(anaPage, { x: 992, y: 262 }, ["y"]);
    const biaScreen = anaPage.getByRole("region", { name: "Tela de bia" });
    await biaScreen.getByRole("button", { name: "Assistir à transmissão de bia" }).click();
    await biaScreen.getByRole("button").dblclick();
    await expect.poll(() => isFull(anaPage)).toBe(true);
    const title = anaPage.getByRole("heading", { name: "Tela de bia" });
    expect(await title.evaluate((heading) => heading.scrollWidth <= heading.clientWidth)).toBe(true);
    await expect(anaPage.getByRole("dialog")).toHaveCSS("opacity", "1");
    await anaPage.screenshot({ path: "test-results/tela-cheia-dona.png" });
    await anaPage.getByRole("button", { name: "Parar a tela de bia" }).click();
    await expect(biaPage.getByText("ana parou a sua tela.")).toBeVisible();
    await expect(biaScreen).toHaveCount(0);
    await expect(anaPage.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => isFull(anaPage)).toBe(false);

    // Uma captura por fora da nossa janela não dura: a página recarrega.
    await anaPage.evaluate(() => void Object.assign(window, { __antes: true }));
    expect(await captureAround(anaPage)).toBe("capturou");
    await anaPage.waitForFunction(() => !("__antes" in window));
  } finally {
    await toy.close();
  }
});

test("na mesa: só a dona compartilha, e só quem está dentro vê (#118)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"));
  const toy = await openToyWindow(office, anaPage);
  try {
    const deskId = (await anaPage.evaluate(() => (window as unknown as Hook).__workforces.myDeskId()))!;
    const inside = deskSpot(office.map, deskId);
    const { zone } = office.map.desks.find((desk) => desk.id === deskId)!;
    await walkTo(anaPage, inside);
    await button(anaPage, "Compartilhar tela").click();
    await expect(anaPage.getByText("A mesa está aberta: quem entrar nela vai ver a tela.")).toBeVisible();
    await anaPage.getByRole("button", { name: "Cancelar" }).click();
    await share(anaPage, toy);
    await expect(panel(biaPage)).toHaveCount(0);

    await toy.animate();
    await walkTo(biaPage, inside);
    await watch(biaPage);
    await seesToy(biaPage);
    const before = (await counts(anaPage)).sent;
    await expect.poll(async () => (await counts(anaPage)).sent).toBeGreaterThan(before + 10);
    await expect(button(biaPage, "Apenas na sua mesa/Sala de reunião")).toHaveAttribute("aria-disabled", "true");
    await biaPage.screenshot({ path: "test-results/tela-na-mesa.png" });

    await walkTo(biaPage, { x: inside.x, y: zone.y + zone.height + 30 }, ["y"]);
    await expect(panel(biaPage)).toHaveCount(0);
    // A janela continua mudando, mas sem ninguém dentro nada mais sai do computador de ana.
    await expect(await strip(anaPage).then((one) => one.locator("#texto"))).toHaveText("Você está compartilhando: ninguém vendo");
    const { sent } = await counts(anaPage);
    await stays(async () => (await counts(anaPage)).sent, sent);
    await expect(button(anaPage, LIVE)).toBeVisible();

    // Trocar o que mostra sem sair do ar: o botão verde abre a janela, já no que está no ar.
    await button(anaPage, LIVE).click();
    const dialog = anaPage.getByRole("dialog", { name: "Compartilhar a tela" });
    await expect(dialog.getByRole("button", { name: toy.choice })).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByRole("button", { name: "Trocar", exact: true })).toBeDisabled();
    if (!toy.wholeScreen) {
      const other = await openToyWindow(office, anaPage, { color: "rgb(200,0,80)" });
      try {
        await walkTo(biaPage, inside);
        await watch(biaPage);
        await seesToy(biaPage);
        await anaPage.keyboard.press("Escape");
        await button(anaPage, LIVE).click();
        await dialog.getByRole("button", { name: other.choice }).click();
        await dialog.getByRole("button", { name: "Trocar", exact: true }).click();
        await expect(dialog).toBeHidden();
        await expect.poll(() => toyColor(biaPage)).toBeLessThan(0.01);
        await expect(panel(biaPage)).toBeVisible();
        await expect.poll(() => office.appFor(anaPage).windows().length).toBe(2);
        await expect(await strip(anaPage).then((one) => one.locator("#texto"))).toHaveText("Você está compartilhando: 1 pessoa vendo");
        await button(anaPage, LIVE).click();
      } finally {
        // Parar também fica nesta janela.
        await dialog.getByRole("button", { name: "Parar de compartilhar" }).click();
        await other.close();
        await toy.only();
      }
      await walkTo(biaPage, { x: inside.x, y: zone.y + zone.height + 30 }, ["y"]);
    } else await dialog.getByRole("button", { name: "Parar de compartilhar" }).click();
    await expect(button(anaPage, "Compartilhar tela")).toBeVisible();

    // Ocupado, a janela fechada e a página recarregada também acabam com ele, e a faixa some junto.
    const alone = () => expect.poll(() => office.appFor(anaPage).windows().length).toBe(1);
    await share(anaPage, toy);
    await anaPage.getByRole("button", { name: "Escritório", exact: true }).click();
    await anaPage.getByRole("button", { name: "Disponível", exact: true }).click();
    await alone();
    await anaPage.getByRole("button", { name: "Voltar para Disponível" }).click();
    await expect(button(anaPage, "Compartilhar tela")).toBeVisible();
    if (!toy.wholeScreen) {
      await share(anaPage, toy);
      await strip(anaPage);
      await toy.close();
      await alone();
      await expect(button(anaPage, "Compartilhar tela")).toBeVisible();
    } else {
      await share(anaPage, toy);
      await strip(anaPage);
      await anaPage.reload();
      await alone();
    }
  } finally {
    await toy.close();
  }
});
