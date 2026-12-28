import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { connect, createServer } from "node:net";
import { EOL, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { PASSWORD, closeApp, freePort, launchApp, pickFirstFreeDesk, type LaunchOptions, type LaunchedApp } from "./support/office.js";

/** Ligar sobe o servidor no Node do sistema, e ele tem até 20 s para dizer que subiu. */
const START_MS = 30_000;
/** Na WAN sem roteador: a busca UPnP desiste em ~5 s, e o servidor reinicia com o endereço da rede local. */
const WAN_MS = 20_000;
/** Depois de o app sair, quanto a porta pode levar para ficar livre. */
const PORT_FREE_MS = 10_000;
/** Quanto uma tela que depende do escritório (entrar, barra de cima, mapa) pode levar: o jogo é desenhado por software. */
const PAGE_MS = 30_000;

/** Quantas linhas do console do processo principal de cada app ficam guardadas para o log de uma falha. */
const LOG_KEEP = 200;

/** Sem servidor do harness: o escritório é o que o app do anfitrião sobe. Cada app tem a pasta de dados dele aqui dentro. */
let dir: string | undefined;
/** Os apps abertos e quem usa cada um: o `afterAll` fecha os que sobrarem, e uma falha mostra a tela e o console deles. */
const opened = new Map<ElectronApplication, { who: string; page: Page; log: string[] }>();

test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-e2e-host-"));
});
test.afterEach(async ({}, testInfo) => {
  // Este E2E só roda no CI: sem isto, uma falha diria qual elemento faltou, e não o aviso que a tela mostrou no lugar
  // (Node ausente, porta ocupada) nem o que o app e o servidor embutido escreveram.
  if (testInfo.status === testInfo.expectedStatus) return;
  for (const { who, page, log } of opened.values()) {
    const screen = await page.locator("body").innerText({ timeout: 2_000 }).catch(() => "(a tela não respondeu)");
    console.log(`tela do ${who} na falha:${EOL}${screen}${EOL}console do ${who}:${EOL}${log.join(EOL)}`);
  }
});
test.afterAll(async () => {
  // Fechar o app do anfitrião também desliga o escritório dele.
  const apps = [...opened.keys()];
  opened.clear();
  await Promise.all(apps.map((app) => closeApp(app)));
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function openApp(who: string, options?: LaunchOptions): Promise<LaunchedApp> {
  const launched = await launchApp(dir!, options);
  const log: string[] = [];
  launched.app.on("console", (message) => {
    log.push(message.text());
    if (log.length > LOG_KEEP) log.shift();
  });
  opened.set(launched.app, { who, page: launched.page, log });
  return launched;
}

async function quitApp(app: ElectronApplication): Promise<void> {
  opened.delete(app);
  await closeApp(app);
}

/**
 * Entra pela tela de entrar (#42): com um nome novo (o do perfil, #49) a conta nasce ali, com a senha do escritório. No próprio
 * escritório, o anfitrião não a digita: o app a manda sozinho (#46). Espera o escritório abrir.
 */
async function createAccount(page: Page, name: string, { ownOffice = false } = {}): Promise<void> {
  await expect(page.getByText(`Entrar como ${name}`)).toBeVisible();
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
  if (ownOffice) await expect(page.getByRole("textbox", { name: "Senha do escritório" })).toHaveCount(0);
  else await page.getByRole("textbox", { name: "Senha do escritório" }).fill(OFFICE_PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator(".office-status .who")).toHaveText(name, { timeout: PAGE_MS });
  await page.waitForFunction(() => "__workforces" in window, undefined, { timeout: PAGE_MS });
  await pickFirstFreeDesk(page);
}

/** O nome que o anfitrião dá ao escritório: ele aparece na lista do convidado e no Configurar. */
const OFFICE_NAME = "Estúdio da Ana";
/** A senha do escritório: pedida a quem cria conta (#42). */
const OFFICE_PASSWORD = "segredo-do-time";

/** Alguém atende em 127.0.0.1 nessa porta? Sem resposta no prazo conta como "atende": só a recusa prova a porta livre. */
function answers(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    socket.setTimeout(2_000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

test("o anfitrião cria o escritório com senha, o convidado entra por IP e porta e troca o endereço, e sair solta a porta", async () => {
  // Dois apps, um servidor que liga e reinicia e a busca UPnP: mais que o prazo padrão de um teste.
  test.setTimeout(180_000);
  const port = await freePort();

  // 1. Criar: com nome, Hospedar LAN e o endereço sugerido. A porta é do app: a sondada, pelo WF_HOST_FIRST_PORT.
  const host = await openApp("anfitrião", { firstPort: port, name: "ana" });
  await host.page.getByRole("button", { name: "Criar escritório" }).click();
  await expect(host.page.getByRole("heading", { name: "Criar escritório" })).toBeVisible();
  await host.page.getByRole("textbox", { name: "Nome do escritório" }).fill(OFFICE_NAME);
  await host.page.locator("input[type=password]").fill(OFFICE_PASSWORD);
  await expect(host.page.getByRole("radio", { name: /Hospedar LAN/ })).toBeChecked();
  const suggested = host.page.getByRole("combobox", { name: "Endereço na rede" });
  // Vazio só sem rede nenhuma; no runner, é o IPv4 dele.
  await expect(suggested).not.toHaveValue("");
  const lanAddress = await suggested.inputValue();
  await host.page.getByRole("button", { name: "Criar e entrar" }).click();
  // O escritório acabou de nascer: o anfitrião entra pela tela de entrar no próprio escritório e cria a conta dele.
  await expect(host.page.getByRole("heading", { name: `Entrar em ${OFFICE_NAME}` })).toBeVisible({ timeout: START_MS });
  await createAccount(host.page, "ana", { ownOffice: true });
  const hostPin = (JSON.parse(readFileSync(join(host.dataDir, "host.json"), "utf8")) as { pin: string }).pin;

  // 2. Entrar: o convidado digita o IP e a porta do anfitrião. O app confia no certificado na primeira conexão e guarda o pino;
  // com um nome novo e a senha do escritório, a conta nasce ali.
  const guest = await openApp("convidado", { name: "bruno" });
  await guest.page.getByRole("button", { name: "Entrar num escritório" }).click();
  await guest.page.getByRole("textbox", { name: "IP" }).fill(lanAddress);
  await guest.page.getByRole("textbox", { name: "Porta" }).fill(String(port));
  await guest.page.getByRole("button", { name: "Continuar" }).click();
  await expect(guest.page.getByRole("heading", { name: `Entrar em ${OFFICE_NAME}` })).toBeVisible({ timeout: PAGE_MS });
  await expect(guest.page.getByRole("textbox", { name: "Senha do escritório" })).toBeVisible();
  await guest.page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
  await guest.page.getByRole("textbox", { name: "Senha do escritório" }).fill("errada");
  await guest.page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(guest.page.getByRole("alert")).toContainText("A senha do escritório está errada ou faltando.");
  await createAccount(guest.page, "bruno");
  const profile = JSON.parse(readFileSync(join(guest.dataDir, "offices.json"), "utf8")) as { offices: { pin: string | null; anchor: string | null }[] };
  expect(profile.offices).toHaveLength(1);
  const saved = profile.offices[0]!;
  expect(saved.pin).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(saved.pin).toBe(hostPin);
  expect(saved.anchor).toContain("BEGIN CERTIFICATE");

  // 4. Trocar endereço: o mesmo escritório por outro caminho (127.0.0.1). O pino guardado vale para o endereço novo. A lista
  // mostra o nome que o escritório informou (#40), que chega com o teste de "no ar".
  await guest.page.keyboard.press("Escape");
  await guest.page.getByRole("button", { name: "Sair do escritório", exact: true }).click();
  await guest.page.getByRole("button", { name: "Escritórios", exact: true }).click();
  await guest.page.getByRole("button", { name: `Mais opções de ${OFFICE_NAME}` }).click({ timeout: PAGE_MS });
  await guest.page.getByRole("button", { name: `Trocar o endereço de ${OFFICE_NAME}` }).click();
  await guest.page.getByRole("textbox", { name: "IP" }).fill("127.0.0.1");
  await guest.page.getByRole("textbox", { name: "Porta" }).fill(String(port));
  await guest.page.getByRole("button", { name: "Salvar" }).click();
  await guest.page.getByRole("button", { name: `Entrar em ${OFFICE_NAME}` }).click({ timeout: PAGE_MS });
  // Direto no escritório, ainda como bruno: sem entrar de novo.
  await expect(guest.page.locator(".office-status .who")).toHaveText("bruno", { timeout: PAGE_MS });
  // A mesma entrada, com o endereço novo e o mesmo pino.
  const moved = JSON.parse(readFileSync(join(guest.dataDir, "offices.json"), "utf8")) as { offices: { url: string; pin: string | null }[] };
  expect(moved.offices.map((office) => [office.url, office.pin])).toEqual([[`https://127.0.0.1:${port}`, saved.pin]]);

  // 5. WAN sem roteador: o runner não tem UPnP. Configurar só configura: salvar volta para Meu escritório, que diz, sem
  // ensinar nada, que o roteador não abriu a porta nem informou o IP público.
  await host.page.keyboard.press("Escape");
  await host.page.getByRole("button", { name: "Sair do escritório", exact: true }).click();
  await host.page.getByRole("button", { name: "Meu escritório" }).click();
  await host.page.getByRole("button", { name: "Configurar" }).click();
  // O nome no título e no campo mostra que o formulário já carregou as escolhas gravadas (que senão viriam por cima da WAN).
  await expect(host.page.getByRole("heading", { name: `Configurar ${OFFICE_NAME}` })).toBeVisible();
  await expect(host.page.getByRole("textbox", { name: "Nome do escritório" })).toHaveValue(OFFICE_NAME);
  await host.page.getByRole("radio", { name: /Hospedar WAN/ }).check();
  await host.page.getByRole("button", { name: "Salvar" }).click();
  await expect(host.page.getByText(`O roteador não abriu a porta ${port} sozinho.`)).toBeVisible({ timeout: WAN_MS });
  await expect(host.page.getByText("O roteador não informou o IP público")).toBeVisible();

  // 6. Porta ocupada: com o escritório desligado, outro programa pega a porta. Ligar falha, o app não troca de porta sozinho,
  // e "Usar outra porta" escolhe a seguinte livre, grava e entra.
  await host.page.getByRole("button", { name: "Desligar" }).click();
  // Desligar fecha o escritório que estava aberto (o do anfitrião), e a página continua em Meu escritório (#43).
  await expect(host.page.getByRole("button", { name: "Ligar e entrar" })).toBeVisible({ timeout: START_MS });
  // Quem conectar (o convidado tenta reconectar nessa porta) cai na hora: senão o close esperaria essas conexões para sempre.
  const blocker = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve) => blocker.listen(port, "0.0.0.0", resolve));
  try {
    await host.page.getByRole("button", { name: "Ligar e entrar" }).click();
    await expect(host.page.locator(".port-busy")).toContainText(`A porta ${port} está ocupada por outro programa.`, { timeout: WAN_MS });
    await host.page.getByRole("button", { name: "Usar outra porta" }).click();
    await expect(host.page.locator(".office-status .who")).toHaveText("ana", { timeout: WAN_MS });
  } finally {
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
  }
  const newPort = (JSON.parse(readFileSync(join(host.dataDir, "host.json"), "utf8")) as { port: number }).port;
  expect(newPort).toBeGreaterThan(port);

  // 7. Fechar: sair do app do anfitrião desliga o servidor (o convidado já caiu no desligar do passo 6), e nenhum processo
  // dele fica segurando a porta. Antes, a porta atende: a recusa depois não é por engano da sonda.
  expect(await answers(newPort)).toBe(true);
  await quitApp(host.app);
  await expect.poll(() => answers(newPort), { timeout: PORT_FREE_MS }).toBe(false);
});

test("apagar o escritório limpa tudo, solta a porta e deixa criar outro (#164)", async () => {
  test.setTimeout(120_000);
  const port = await freePort();
  const { page, dataDir } = await openApp("anfitrião que apaga", { firstPort: port, name: "ana" });
  const file = (name: string) => join(dataDir, name);
  const hostPin = () => (JSON.parse(readFileSync(file("host.json"), "utf8")) as { pin: string | null }).pin;
  const create = async (name: string) => {
    await page.getByRole("button", { name: "Criar escritório" }).click();
    await page.getByRole("textbox", { name: "Nome do escritório" }).fill(name);
    await page.getByRole("button", { name: "Criar e entrar" }).click();
    await expect(page.getByRole("heading", { name: `Entrar em ${name}` })).toBeVisible({ timeout: START_MS });
  };

  await create("Primeiro");
  await createAccount(page, "ana", { ownOffice: true });
  const firstPin = hostPin();
  expect(firstPin).not.toBeNull();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sair do escritório", exact: true }).click();
  await page.getByRole("button", { name: "Meu escritório" }).click();

  // Cancelar não mexe em nada: o escritório continua no ar.
  const confirm = page.getByRole("dialog", { name: "Apagar este escritório?" });
  await page.getByRole("button", { name: "Apagar escritório" }).click();
  await expect(confirm).toContainText("Não dá para desfazer.");
  await confirm.getByRole("button", { name: "Cancelar" }).click();
  await expect(confirm).toHaveCount(0);
  expect(await answers(port)).toBe(true);

  // Apagar com ele no ar: sai do ar, some do disco, e o menu volta a oferecer criar um.
  await page.getByRole("button", { name: "Apagar escritório" }).click();
  await confirm.getByRole("button", { name: "Apagar tudo" }).click();
  await expect(page.getByRole("button", { name: "Criar escritório" })).toBeVisible({ timeout: START_MS });
  await expect.poll(() => answers(port), { timeout: PORT_FREE_MS }).toBe(false);
  expect([existsSync(file("office")), existsSync(file("host.json"))]).toEqual([false, false]);
  expect((JSON.parse(readFileSync(file("offices.json"), "utf8")) as { offices: unknown[] }).offices).toEqual([]);

  // Outro, na mesma porta e com outro certificado: a conta nasce de novo, sem aviso de certificado trocado.
  await create("Segundo");
  await expect(page.getByText("apresenta outro certificado")).toHaveCount(0);
  await createAccount(page, "ana", { ownOffice: true });
  expect(hostPin()).not.toBe(firstPin);
});
