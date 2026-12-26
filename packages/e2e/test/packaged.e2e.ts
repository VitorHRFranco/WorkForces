import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { EOL, homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { PLAN_DESKS } from "@workforces/protocol";
import { PASSWORD, closeAgentTerminals, closeApp, fakeClaude, freePort, launchApp, stubPicker, pickFirstFreeDesk } from "./support/office.js";
import { serveUpdateFeed } from "./support/update-feed.js";

/** O app instalado pelo CI do instalador (package.yml): o WorkForces.exe no Windows, o `workforces` do AppImage no Linux. Sem ele, o teste não roda. */
const EXE = process.env.WF_PACKAGED_EXE;
/** Ligar sobe o servidor no Node que o app traz, e ele tem até 20 s para dizer que subiu. */
const START_MS = 30_000;
/** Quanto uma tela que depende do escritório (a barra de cima) pode levar: o jogo é desenhado por software. */
const PAGE_MS = 30_000;
/** Depois de o app sair, quanto a porta pode levar para ficar livre. */
const PORT_FREE_MS = 10_000;
/** Quantas linhas do console do processo principal ficam guardadas para o log de uma falha. */
const LOG_KEEP = 200;
/** A primeira verificação de atualização sai 10 s depois de a janela abrir (FIRST_CHECK_MS do app); a ida aos Releases leva o resto. */
const UPDATE_CHECK_MS = 120_000;
/** O fim de uma verificação no log do app (update.ts), com sucesso ou com falha. O console traz a linha com data, nível e origem na frente. */
const CHECK_DONE = /\[atualização\] verificação (terminou|falhou)/;

test.skip(!EXE, "só roda com WF_PACKAGED_EXE apontando para o app instalado");

/** O app aberto, se ainda estiver: o `afterEach` fecha, e uma falha mostra a tela e o console dele. */
let opened: { app: ElectronApplication; page: Page; log: string[] } | undefined;
const dirs: string[] = [];

test.afterEach(async ({}, testInfo) => {
  if (!opened) return;
  // Este E2E só roda no CI: sem isto, uma falha diria qual elemento faltou, e não o aviso que a tela mostrou no lugar.
  if (testInfo.status !== testInfo.expectedStatus) {
    const screen = await opened.page.locator("body").innerText({ timeout: 2_000 }).catch(() => "(a tela não respondeu)");
    console.log(`tela do app instalado na falha:${EOL}${screen}${EOL}console do app:${EOL}${opened.log.join(EOL)}`);
  }
  // O próximo teste abre o app de novo: este não pode ficar rodando.
  await closeApp(opened.app);
  opened = undefined;
});
test.afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** As pastas do PATH com e sem um node.exe; as sem ficam para o app (ele chama o powershell.exe, que mora no System32). */
function splitPath(path: string): { withNode: string[]; rest: string[] } {
  const entries = path.split(delimiter).filter((entry) => entry !== "");
  const nodeFile = process.platform === "win32" ? "node.exe" : "node";
  const hasNode = (entry: string): boolean => existsSync(join(entry.replace(/"/g, ""), nodeFile));
  return { withNode: entries.filter(hasNode), rest: entries.filter((entry) => !hasNode(entry)) };
}

/**
 * Troca variáveis do ambiente do teste enquanto `run` roda e depois devolve as de antes. O `launchApp` copia o ambiente ao
 * abrir o app; no Windows, `process.env.PATH` também troca o `Path` (lá o nome não diferencia maiúsculas).
 */
async function withEnv<T>(vars: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const saved = Object.keys(vars).map((key) => [key, process.env[key]] as const);
  Object.assign(process.env, vars);
  try {
    return await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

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

/**
 * Da tela inicial ao escritório aberto como ana: Criar, com nome e Hospedar LAN (a porta é a sondada, pelo
 * WF_HOST_FIRST_PORT dado ao abrir; o servidor sobe no Node que o app copiou para o WF_RUNTIME_DIR), e a primeira conta.
 */
async function createAndEnter(page: Page): Promise<void> {
  const create = page.getByRole("button", { name: "Criar escritório" });
  await expect(create).toBeVisible();
  await create.click();
  await expect(page.getByRole("heading", { name: "Criar escritório" })).toBeVisible();
  await page.getByRole("textbox", { name: "Nome do escritório" }).fill("Loja");
  // Os mapas das plantas e os pisos vêm no pacote (#126).
  for (const choice of [/^Aberta/, /^Estúdio/, "Porcelanato"]) await page.getByRole("radio", { name: choice }).click();
  await page.getByRole("radio", { name: /Hospedar LAN/ }).check();
  await page.getByRole("button", { name: "Criar e entrar" }).click();
  await expect(page.getByRole("heading", { name: "Entrar em Loja" })).toBeVisible({ timeout: START_MS });
  await expect(page.getByText("Entrar como ana")).toBeVisible();
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator(".office-status .who")).toHaveText("ana", { timeout: PAGE_MS });
  // A primeira entrada pede a mesa (#68).
  await page.waitForFunction(() => "__workforces" in window, undefined, { timeout: PAGE_MS });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __workforces: { freeDeskIds(): string[] } }).__workforces.freeDeskIds().length)).toBe(PLAN_DESKS.open);
  await pickFirstFreeDesk(page);
}

test("o app instalado cria o escritório com o Node que traz, sem Node no PATH, e sair solta a porta", async () => {
  // A primeira abertura copia o runtime antes da janela, e o servidor sobe depois: mais que o prazo padrão de um teste.
  test.setTimeout(180_000);
  const root = mkdtempSync(join(tmpdir(), "wf-e2e-instalado-"));
  dirs.push(root);
  const runtimeDir = join(root, "runtime");
  // O Node que roda o teste está no PATH: sem nenhuma pasta para tirar, o teste não provaria nada.
  const path = splitPath(process.env.PATH ?? "");
  expect(path.withNode).not.toHaveLength(0);
  const env = { PATH: path.rest.join(delimiter), WF_RUNTIME_DIR: runtimeDir, WF_NO_UPDATE: "1" };
  const port = await freePort();
  const { app, page, dataDir } = await withEnv(env, () => launchApp(root, { executablePath: EXE!, firstPort: port, name: "ana" }));
  const log: string[] = [];
  app.on("console", (message) => {
    log.push(message.text());
    if (log.length > LOG_KEEP) log.shift();
  });
  opened = { app, page, log };

  // 1 a 3. A tela inicial, criar o escritório no Node do app e entrar com a primeira conta.
  await createAndEnter(page);

  // 4. O Node do app ficou no runtime copiado, fora da pasta de instalação.
  const nodes = readdirSync(runtimeDir).filter((name) => /^node-[\d.]+$/.test(name));
  expect(nodes).toHaveLength(1);
  // `node.exe` no Windows; no Linux (#16), o `node`.
  expect(existsSync(join(runtimeDir, nodes[0]!, process.platform === "win32" ? "node.exe" : "node"))).toBe(true);

  // 5. O app instalado grava o log na pasta de dados dele, com a linha de abertura (#25).
  await expect
    .poll(() => {
      try {
        return readFileSync(join(dataDir, "logs", "app.log"), "utf8");
      } catch {
        return "";
      }
    })
    .toMatch(/info \[app\] WorkForces \S+ · Electron /);
  // O koffi (módulo nativo do minimizar a janela do agente e do dono dos canais) carrega no app instalado do Windows.
  if (process.platform === "win32") {
    await expect
      .poll(() => {
        try {
          return readFileSync(join(dataDir, "logs", "app.log"), "utf8");
        } catch {
          return "";
        }
      })
      .toContain("info [janela] koffi carregado");
  }
  // Quanto a primeira abertura esperou pela cópia do runtime (#28): vai para o log do CI, para medir o tempo de instalar.
  const runtimeLine = readFileSync(join(dataDir, "logs", "app.log"), "utf8").match(/runtime pronto em \d+ ms/);
  expect(runtimeLine).not.toBeNull();
  console.log(`primeira abertura: ${runtimeLine![0]}`);

  // 6. Sair desliga o escritório, e nenhum processo dele fica segurando a porta.
  expect(await answers(port)).toBe(true);
  opened = undefined;
  await closeApp(app);
  await expect.poll(() => answers(port), { timeout: PORT_FREE_MS }).toBe(false);
});

test("o app instalado, com a atualização ligada, verifica os Releases e continua de pé", async () => {
  // A primeira abertura copia o runtime antes da janela, e a primeira verificação sai 10 s depois dela.
  test.setTimeout(240_000);
  // Sem WF_NO_UPDATE o `autoUpdater` de verdade nasce e vai aos Releases do GitHub. O teste não clica em "Atualizar"
  // (com um release mais novo que a versão do branch, o app baixaria em segundo plano).
  expect(process.env.WF_NO_UPDATE, "o teste precisa da atualização ligada").toBeUndefined();
  const root = mkdtempSync(join(tmpdir(), "wf-e2e-atualizacao-"));
  dirs.push(root);
  // Só verifica: um release mais novo que a versão do branch nunca é baixado nem instalado ao fechar (#15).
  const { app, page } = await withEnv({ WF_RUNTIME_DIR: join(root, "runtime"), WF_UPDATE_NO_DOWNLOAD: "1" }, () =>
    launchApp(root, { executablePath: EXE! }),
  );
  const log: string[] = [];
  const updateLog: string[] = [];
  let result: string | undefined;
  app.on("console", (message) => {
    const text = message.text();
    log.push(text);
    if (log.length > LOG_KEEP) log.shift();
    // As linhas do app (update.ts) e as do electron-updater, que escreve no console do processo principal.
    if (/atualiza|update/i.test(text)) updateLog.push(text);
    if (result === undefined && CHECK_DONE.test(text)) result = text;
  });
  opened = { app, page, log };

  // 1. A tela inicial abre normalmente.
  const create = page.getByRole("button", { name: "Criar escritório" });
  await expect(create).toBeVisible();

  // 2. A primeira verificação termina (sem release publicado, falha; com o da mesma versão, não acha nada novo) e só vai ao log.
  await expect.poll(() => result, { timeout: UPDATE_CHECK_MS, message: "a primeira verificação de atualização não terminou" }).toBeDefined();
  console.log(`verificação de atualização no app instalado:${EOL}${updateLog.join(EOL)}`);
  expect(updateLog.some((line) => line.includes("[atualização] verificando os Releases"))).toBe(true);

  // 3. O app continua de pé: o processo principal e a janela respondem.
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await expect(create).toBeVisible();
  await create.click();
  await expect(page.getByRole("heading", { name: "Criar escritório" })).toBeVisible();

  // 4. E fecha sozinho, sem precisar ser morto.
  opened = undefined;
  expect(await closeApp(app)).toBe(true);
});

// O invólucro roda no Node e com o node-pty que o AppImage traz: só o pacote prova que esses módulos de Linux vieram (#16).
// No Windows, o runner não tem o wt.exe; lá o Chamar agente é conferido pelos testes de unidade.
test("Chamar agente no app instalado (Linux): o terminal abre e o agente aparece em Meus agentes", async () => {
  test.skip(process.platform !== "linux", "só no Linux");
  test.setTimeout(180_000);
  const root = mkdtempSync(join(tmpdir(), "wf-e2e-agente-"));
  dirs.push(root);
  const project = join(root, "projeto");
  mkdirSync(project);
  const port = await freePort();
  try {
    const { app, page } = await withEnv({ WF_RUNTIME_DIR: join(root, "runtime"), WF_NO_UPDATE: "1" }, () =>
      launchApp(root, {
        executablePath: EXE!,
        firstPort: port,
        name: "ana",
        env: { WF_TERMINAL: "xterm", WORKFORCES_CLAUDE_BIN: fakeClaude(root, "ana") },
      }),
    );
    const log: string[] = [];
    app.on("console", (message) => {
      log.push(message.text());
      if (log.length > LOG_KEEP) log.shift();
    });
    opened = { app, page, log };
    await createAndEnter(page);

    await stubPicker(app, project);
    await page.getByRole("button", { name: "Chamar agente" }).click();
    await page.getByRole("button", { name: "Claude", exact: true }).click();
    await page.getByRole("button", { name: "Meus agentes" }).click();
    const panel = page.getByRole("region", { name: "Meus agentes" });
    await expect(panel).toContainText("agente de brinquedo", { timeout: 60_000 });
    await expect(panel).toContainText("token de teste: ••••");
  } finally {
    closeAgentTerminals();
  }
});

/** A pasta com o release mais novo que o CI monta (o latest.yml, o instalador e o .blockmap de 0.1.1-ci). */
const FEED_DIR = process.env.WF_UPDATE_FEED_DIR;
const NEXT_VERSION = process.env.WF_NEXT_VERSION ?? "";
/** Achar a versão nova, baixar ~150 MB de dentro do runner, instalar em silêncio e reabrir. */
const UPDATE_ROUND_MS = 240_000;

test("Atualiza: baixa a versão nova servida no runner, reinicia e volta já nela", async () => {
  test.skip(!FEED_DIR, "só roda com WF_UPDATE_FEED_DIR apontando para o release mais novo");
  test.setTimeout(UPDATE_ROUND_MS + 120_000);
  const feed = await serveUpdateFeed(FEED_DIR!);
  const root = mkdtempSync(join(tmpdir(), "wf-e2e-atualiza-"));
  dirs.push(root);
  try {
    const { app, page, dataDir } = await withEnv({ WF_RUNTIME_DIR: join(root, "runtime"), WF_UPDATE_URL: feed.url }, () =>
      launchApp(root, { executablePath: EXE! }),
    );
    const log: string[] = [];
    app.on("console", (message) => {
      log.push(message.text());
      if (log.length > LOG_KEEP) log.shift();
    });
    opened = { app, page, log };

    // 1. A versão nova é achada e baixada em segundo plano; a faixa aparece no topo do app.
    await expect(page.getByText(`A versão ${NEXT_VERSION} já foi baixada.`)).toBeVisible({ timeout: UPDATE_ROUND_MS });

    // 2. "Atualizar": o app sai e o instalador da versão nova roda em silêncio e reabre o app.
    opened = undefined;
    const closed = new Promise<void>((resolve) => app.process().once("exit", () => resolve()));
    await page.getByRole("button", { name: "Atualizar", exact: true }).click();
    await closed;

    // 3. O app reaberto é o novo. O instalador (no Linux, o próprio AppImage trocado) o abre como o usuário, talvez sem o
    //    ambiente deste teste: o log pode estar na pasta de dados do teste ou na padrão.
    const standard =
      process.platform === "win32" ? join(process.env.APPDATA ?? "", "@workforces", "app") : join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "@workforces", "app");
    const logs = [join(dataDir, "logs", "app.log"), join(standard, "logs", "app.log")];
    const read = (): string => logs.map((path) => (existsSync(path) ? readFileSync(path, "utf8") : "")).join(EOL);
    await expect.poll(read, { timeout: UPDATE_ROUND_MS, message: "o app não voltou na versão nova" }).toContain(`WorkForces ${NEXT_VERSION} ·`);
  } finally {
    await feed.close();
    // O app que o instalador reabriu não é do Playwright: sai aqui, para os passos seguintes do CI. No Linux, o AppImage
    // e o app que ele montou (em /tmp/.mount_*).
    const kills: Array<[string, string[]]> =
      process.platform === "win32" ? [["taskkill", ["/IM", "WorkForces.exe", "/F"]]] : [["pkill", ["-f", EXE!]], ["pkill", ["-f", "/tmp/.mount_"]]];
    for (const [file, args] of kills) {
      try {
        execFileSync(file, args, { stdio: "ignore" });
      } catch {
        // Nenhum aberto.
      }
    }
  }
});
