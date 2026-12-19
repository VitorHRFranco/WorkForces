import { expect, test, type Locator, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

/** O giro do post-it em graus (0 quando reto), lido da matriz de `transform`. */
const tilt = (button: Locator) =>
  button.evaluate((el) => {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform === "none" ? undefined : getComputedStyle(el).transform);
    return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI * 10) / 10;
  });

/** Desliga as animações pelo Esc → Configurações e volta ao escritório. */
async function turnOffAnimations(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  const pause = page.getByRole("dialog", { name: "Pausa" });
  await pause.getByRole("button", { name: "Configurações" }).click();
  await page.getByRole("tab", { name: "Gráficos" }).click();
  const box = page.getByRole("dialog", { name: "Configurações" }).getByRole("checkbox", { name: "Animações" });
  await expect(box).toBeChecked();
  await box.uncheck();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("html")).toHaveClass(/sem-animacao/);
}

test("o botão da pilha em uso inclina e sobe; fora de uso volta reto (#81)", async () => {
  const page = await office.login(await office.account("ana"));
  const officeButton = page.getByRole("button", { name: "Escritório", exact: true });
  const agents = page.getByRole("button", { name: "Meus agentes", exact: true });

  await expect.poll(() => tilt(officeButton)).toBe(0);

  // Menu aberto: o post-it gira alguns graus.
  await officeButton.click();
  await expect(officeButton).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => Math.abs(await tilt(officeButton))).toBeGreaterThanOrEqual(2);
  await expect.poll(async () => Math.abs(await tilt(officeButton))).toBeLessThanOrEqual(5);

  // Fechado: volta reto.
  await officeButton.click();
  await expect(officeButton).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => tilt(officeButton)).toBe(0);

  // "Meus agentes" aberto também conta como em uso.
  await agents.click();
  await expect(agents).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => Math.abs(await tilt(agents))).toBeGreaterThanOrEqual(2);
});

test("com as animações desligadas no Esc, o botão muda sem animação (#81)", async () => {
  const page = await office.login(await office.account("bia"));
  await turnOffAnimations(page);
  const officeButton = page.getByRole("button", { name: "Escritório", exact: true });
  await officeButton.click();
  await expect(officeButton).toHaveAttribute("aria-expanded", "true");
  expect(await officeButton.evaluate((el) => getComputedStyle(el).transitionDuration.split(",").every((d) => parseFloat(d) === 0))).toBe(true);
  expect(Math.abs(await tilt(officeButton))).toBeGreaterThanOrEqual(2);
});

test("ao sair de uso com o mouse em cima, o nome só aparece com o botão já reto (#81)", async () => {
  const page = await office.login(await office.account("caio"));
  const officeButton = page.getByRole("button", { name: "Escritório", exact: true });
  await officeButton.click();
  await expect.poll(async () => Math.abs(await tilt(officeButton))).toBeGreaterThanOrEqual(2);

  // Fecha com o mouse parado no botão e amostra, quadro a quadro, o nome visível junto com o giro.
  const samples = page.evaluate(
    () =>
      new Promise<{ opacity: number; tilt: number }[]>((resolve) => {
        const button = document.querySelector<HTMLElement>('.corner-stack button[aria-expanded="true"]')!;
        const balloon = button.querySelector<HTMLElement>(".wf-balao")!;
        const out: { opacity: number; tilt: number }[] = [];
        const start = performance.now();
        const step = () => {
          const style = getComputedStyle(button).transform;
          const m = new DOMMatrixReadOnly(style === "none" ? undefined : style);
          const look = getComputedStyle(balloon);
          out.push({ opacity: look.display === "none" ? 0 : Number(look.opacity), tilt: Math.abs((Math.atan2(m.b, m.a) * 180) / Math.PI) });
          if (performance.now() - start < 900) requestAnimationFrame(step);
          else resolve(out);
        };
        requestAnimationFrame(step);
      }),
  );
  await officeButton.click();
  const frames = await samples;
  expect(frames.filter((f) => f.opacity > 0.05 && f.tilt > 0.3)).toEqual([]);
  await expect(officeButton).toHaveAttribute("aria-expanded", "false");
});

/** Nome, duração e atraso da animação de cada elemento (em ms). */
const animations = (locator: Locator) =>
  locator.evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      return { name: s.animationName, duration: parseFloat(s.animationDuration) * 1000, delay: parseFloat(s.animationDelay) * 1000 };
    }),
  );

test("os itens de um menu entram em cascata, do lado do botão para fora; Personalizar e as abas entram com animação (#81)", async () => {
  const page = await office.login(await office.account("dani"));
  const officeButton = page.getByRole("button", { name: "Escritório", exact: true });

  // A inclinação é fluida: entra em meio segundo.
  await officeButton.click();
  const enter = await officeButton.evaluate((el) => Math.max(...getComputedStyle(el).transitionDuration.split(",").map((d) => parseFloat(d))));
  expect(enter).toBeGreaterThanOrEqual(0.45);

  // Os minis: animação de entrada, e o mais perto do botão (o último) começa primeiro.
  const minis = page.getByRole("group", { name: "Escritório" }).getByRole("button");
  const list = await animations(minis);
  expect(list.length).toBeGreaterThanOrEqual(3);
  for (const item of list) expect(item.name).toBe("wf-mini-in");
  const delays = list.map((item) => item.delay);
  expect(delays).toEqual([...delays].sort((a, b) => b - a));
  expect(delays[0]).toBeGreaterThan(delays.at(-1)!);
  await officeButton.click();

  // Personalizar: o modal entra com animação, e as abas em cascata.
  await page.getByRole("button", { name: "Personalizar personagem", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Personalizar" });
  await expect(dialog).toBeVisible();
  expect((await animations(dialog))[0]!.name).toBe("wf-modal-in");
  // As abas só chegam depois de o perfil responder.
  await expect(dialog.locator(".cz-abas > *")).toHaveCount(7);
  const tabs = await animations(dialog.locator(".cz-abas > *"));
  expect(tabs.length).toBeGreaterThanOrEqual(5);
  for (const tab of tabs) expect(tab.name).toBe("wf-aba-in");
  expect(tabs[1]!.delay).toBeGreaterThan(tabs[0]!.delay);
  await dialog.getByRole("button", { name: "Cancelar" }).click();

  // Meus agentes: o painel desliza e as abas entram em cascata.
  await page.getByRole("button", { name: "Meus agentes", exact: true }).click();
  const panel = page.locator(".desk-panel");
  await expect(panel).toBeVisible();
  expect((await animations(panel))[0]!.name).toBe("wf-painel-in");
  await expect(panel.getByRole("button", { name: "Histórico" })).toBeVisible();
  for (const tab of await animations(panel.locator(".wf-tabs > *"))) expect(tab.name).toBe("wf-aba-in");
});

test("com as animações desligadas no Esc, menus, modal e abas aparecem sem animação; a escolha fica gravada (#81)", async () => {
  const page = await office.login(await office.account("eva"));
  await turnOffAnimations(page);
  const saved = await page.evaluate(() => (window as unknown as { workforces: { prefs: { animations: { get(): Promise<boolean> } } } }).workforces.prefs.animations.get());
  expect(saved).toBe(false);
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  for (const item of await animations(page.getByRole("group", { name: "Escritório" }).getByRole("button"))) expect(item.name).toBe("none");
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  await page.getByRole("button", { name: "Personalizar personagem", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Personalizar" });
  expect((await animations(dialog))[0]!.name).toBe("none");
  await expect(dialog.locator(".cz-abas > *")).toHaveCount(7);
  for (const tab of await animations(dialog.locator(".cz-abas > *"))) expect(tab.name).toBe("none");
});

test("o balão de um mini com o mouse em cima fica acima dos botões grandes (#81)", async () => {
  const page = await office.login(await office.account("fabi"));
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  const minis = page.getByRole("group", { name: "Escritório" }).getByRole("button");
  const first = minis.first();
  await first.hover();
  const z = await first.evaluate((el) => Number(getComputedStyle(el).zIndex) || 0);
  const big = await page.getByRole("button", { name: "Personalizar personagem", exact: true }).evaluate((el) => Number(getComputedStyle(el).zIndex) || 0);
  expect(z).toBeGreaterThan(big);
});

test("as animações são do app: com \"reduzir movimento\" no sistema, elas continuam (#81)", async () => {
  const page = await office.login(await office.account("gil"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  for (const item of await animations(page.getByRole("group", { name: "Escritório" }).getByRole("button"))) expect(item.name).toBe("wf-mini-in");
});

