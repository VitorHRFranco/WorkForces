import { expect, test, type Page } from "@playwright/test";
import { startOffice, stays, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type SoundHook = { __wfSounds: { played(): string[]; clear(): void } };
const played = (page: Page) => page.evaluate(() => (window as unknown as SoundHook).__wfSounds.played());
const clearPlayed = (page: Page) => page.evaluate(() => (window as unknown as SoundHook).__wfSounds.clear());

test("Esc abre a pausa, Continuar fecha e Configurações controla sons e avisos (#80)", async () => {
  const page = await office.login(await office.account("ana"));

  // Esc abre a pausa com foco no primeiro item ("Continuar"); Continuar fecha.
  await page.keyboard.press("Escape");
  const pause = page.getByRole("dialog", { name: "Pausa" });
  await expect(pause).toBeVisible();
  await expect(pause).toHaveAttribute("aria-labelledby", /.+/);
  const cont = pause.getByRole("button", { name: "Continuar" });
  await expect(cont).toBeFocused();
  // O foco não desenha borda: depois do Esc, ela parecia seleção (#82), e nem andando pelo teclado ela aparece (#150).
  const ring = () => page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  const tilt = () => page.evaluate(() => getComputedStyle(document.activeElement!).transform);
  expect(await ring()).toBe("none");
  expect(await tilt()).toBe("none");
  // O Tab não anda entre os botões; quem anda são as setas, e o Enter escolhe (#117).
  await page.keyboard.press("Tab");
  await expect(cont).toBeFocused();
  expect(await ring()).toBe("none");
  await page.keyboard.press("ArrowDown");
  await expect(pause.getByRole("button", { name: "Configurações" })).toBeFocused();
  // Quem anda pelas setas vê o item escolhido sair do lugar.
  await expect.poll(tilt).not.toBe("none");
  expect(await ring()).toBe("none");
  await page.keyboard.press("ArrowUp");
  await expect(cont).toBeFocused();
  await cont.click();
  await expect(pause).toHaveCount(0);

  // Configurações abre em Geral, com "Avisos dos agentes"; "Sons ligados" e "Volume dos sons" ficam em Sons.
  await page.keyboard.press("Escape");
  await expect(pause).toBeVisible();
  await pause.getByRole("button", { name: "Configurações" }).click();
  const settings = page.getByRole("dialog", { name: "Configurações" });
  await expect(settings).toBeVisible();

  const soundsOn = settings.getByRole("checkbox", { name: "Sons ligados" });
  const volume = settings.getByRole("slider", { name: "Volume dos sons" });
  const agentAlerts = settings.getByRole("checkbox", { name: /Avisos dos agentes/ });
  const tab = (name: string) => settings.getByRole("tab", { name });
  await expect(tab("Geral")).toHaveAttribute("aria-selected", "true");
  await expect(agentAlerts).toBeVisible();
  await expect(agentAlerts).toBeChecked();
  // Com um computador só (ou nenhum), Computadores não aparece.
  await expect(settings.getByRole("button", { name: "Ver computadores" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/config-geral.png" });
  const tabTop = async () => (await tab("Geral").locator("..").boundingBox())!.y;
  // A folha entra animada: a posição só vale depois que a animação acaba.
  await settings.evaluate((element) => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity && (a.effect as KeyframeEffect).target?.contains(element)).map((a) => a.finished.catch(() => {}))));
  const top = await tabTop();
  await tab("Gráficos").click();
  await expect(settings.getByRole("checkbox", { name: "Animações" })).toBeVisible();
  await expect(settings.getByRole("checkbox", { name: "Aceleração por GPU" })).toBeVisible();
  await expect(agentAlerts).toHaveCount(0);
  await page.screenshot({ path: "test-results/config-graficos.png" });
  await tab("Sons").click();
  await expect(settings.getByRole("heading", { name: "Volumes" })).toBeVisible();
  await expect(settings.getByRole("heading", { name: "Comunicação" })).toBeVisible();
  await expect(soundsOn).toBeChecked();
  await expect(volume).toBeVisible();
  await expect(settings.getByRole("checkbox", { name: "Música do lounge" })).toBeChecked();
  await expect(settings.getByRole("slider", { name: "Volume da música" })).toHaveValue("40");
  // A folha cresce só para baixo: as abas não fogem do mouse.
  expect(Math.abs((await tabTop()) - top)).toBeLessThan(1);
  await page.screenshot({ path: "test-results/config-sons.png" });

  // O volume vale enquanto arrasta, mas só vai para o perfil ao soltar o controle.
  type Prefs = { workforces: { prefs: { sounds: { get(): Promise<{ on: boolean; volume: number }> } } } };
  const savedVolume = () => page.evaluate(() => (window as unknown as Prefs).workforces.prefs.sounds.get().then((p) => p.volume));
  await expect.poll(savedVolume).toBe(0.5);
  await volume.evaluate((el: HTMLInputElement) => {
    el.value = "20";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(settings.getByText("20%")).toBeVisible();
  await stays(savedVolume, 0.5, 500);
  await volume.evaluate((el: HTMLInputElement) => el.dispatchEvent(new Event("change", { bubbles: true })));
  await expect.poll(savedVolume).toBe(0.2);

  // Desligar "Sons ligados" ali aplica na hora; Esc volta aos itens, com o foco em Configurações, e o Esc seguinte fecha.
  await soundsOn.uncheck();
  await expect(soundsOn).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(pause).toBeVisible();
  await expect(pause.getByRole("button", { name: "Continuar" })).toBeVisible();
  await expect(pause.getByRole("button", { name: "Configurações" })).toBeFocused();
  await expect(pause.getByRole("button", { name: "Sair do escritório" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Com os sons desligados, abrir e fechar o chat não registra som.
  await clearPlayed(page);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const chat = page.getByRole("region", { name: "Chat" });
  await expect(chat).toBeVisible();
  await chat.getByRole("button", { name: "Fechar o chat" }).click();
  await expect(chat).toBeHidden();
  await stays(() => played(page), [], 500);
});

test("o menu Escritório abre a pausa pelo mouse, e Sair do escritório volta ao menu inicial (#82)", async () => {
  const page = await office.login(await office.account("duda"));
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  await page.getByRole("button", { name: "Menu (Esc)", exact: true }).click();
  const pause = page.getByRole("dialog", { name: "Pausa" });
  await expect(pause.getByRole("button", { name: "Continuar" })).toBeFocused();
  await pause.getByRole("button", { name: "Sair do escritório" }).click();
  await expect(page.getByRole("button", { name: "Escritórios", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("pelo teclado: um Esc por passo, e o foco volta para onde a pessoa estava (#82)", async () => {
  const enzo = await office.account("enzo");
  const page = await office.login(enzo);
  // Só com mais de um computador na conta há uma lista para ver.
  for (const name of ["casa", "trabalho"]) await page.evaluate((n) => fetch("/api/tokens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: n }) }), name);
  const officeButton = page.getByRole("button", { name: "Escritório", exact: true });
  const pause = page.getByRole("dialog", { name: "Pausa" });
  const settings = page.getByRole("dialog", { name: "Configurações" });

  // A lista "N online" aberta atrás não gasta nem divide o Esc da pausa.
  await page.getByRole("button", { name: /online/ }).focus();
  await page.keyboard.press("Enter");
  await officeButton.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Menu (Esc)", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(pause.getByRole("button", { name: "Continuar" })).toBeFocused();
  await pause.getByRole("button", { name: "Configurações" }).focus();
  await page.keyboard.press("Enter");
  // As setas trocam de aba, dando a volta; o Tab seguinte entra no conteúdo, e não nas outras abas.
  await expect(settings.getByRole("tab", { name: "Geral" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(settings.getByRole("tab", { name: "Sons" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(settings.getByRole("checkbox", { name: "Sons ligados" })).toBeFocused();
  await settings.getByRole("tab", { name: "Geral" }).click();

  // Esc em Computadores para nas Configurações, no "Ver" de onde saiu.
  const view = settings.getByRole("button", { name: "Ver computadores" });
  await view.focus();
  await page.keyboard.press("Enter");
  const computers = page.getByRole("dialog", { name: "Computadores" });
  await expect(computers).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(computers).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(view).toBeFocused();

  // O volume também grava quando a ficha abre direto, na volta de Computadores.
  const volume = settings.getByRole("slider", { name: "Volume dos sons" });
  await settings.getByRole("tab", { name: "Sons" }).click();
  await volume.focus();
  await page.keyboard.press("ArrowRight");
  type Prefs = { workforces: { prefs: { sounds: { get(): Promise<{ volume: number }> } } } };
  await expect.poll(() => page.evaluate(() => (window as unknown as Prefs).workforces.prefs.sounds.get().then((p) => p.volume))).toBe(0.51);

  await page.keyboard.press("Escape");
  await expect(pause).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(officeButton).toBeFocused();
});

test("com o chat aberto, Esc fecha o chat e não abre a pausa (#80)", async () => {
  const page = await office.login(await office.account("bia"));

  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const chat = page.getByRole("region", { name: "Chat" });
  await expect(chat).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(chat).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Agora que nada está aberto, o Esc abre a pausa.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Pausa" })).toBeVisible();
});

test("com o chat aberto mas o foco fora dele, Esc abre a pausa e o chat fica (#80)", async () => {
  const page = await office.login(await office.account("caio"));

  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const chat = page.getByRole("region", { name: "Chat" });
  await expect(chat).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Pausa" })).toBeVisible();
  await expect(chat).toBeVisible();
});

test("modal aberto com o mouse não devolve o foco ao botão ao fechar (o Enter seguinte é do chat) (#80)", async () => {
  const page = await office.login(await office.account("dani"));

  await page.getByRole("button", { name: "Personalizar" }).click();
  const dialog = page.getByRole("dialog", { name: "Personalizar" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
});
