import { expect, test, type Locator } from "@playwright/test";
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

test("com reduzir movimento, o botão muda sem animação (#81)", async () => {
  const page = await office.login(await office.account("bia"));
  await page.emulateMedia({ reducedMotion: "reduce" });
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
