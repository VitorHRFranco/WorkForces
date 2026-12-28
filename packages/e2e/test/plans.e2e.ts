import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { PLAN_DESKS, type OfficePlan, type Point } from "@workforces/protocol";
import WebSocket from "ws";
import { PASSWORD, closeApp, freePort, launchApp, openTv, openWallBoard, pickFirstFreeDesk, positionOf, startOffice, waitArrived, walkTo } from "./support/office.js";

const MAPS = fileURLToPath(new URL("../../../assets/map/", import.meta.url));
/** Ligar sobe o servidor, e trocar a planta o reinicia. */
const START_MS = 30_000;
const PAGE_MS = 30_000;
const SIZE = { width: 1240, height: 800 };

type Hook = { __workforces: { myDeskId(): string | null; freeDeskIds(): string[]; choosing(): boolean; deskScreenPoint(id: string): Point | null; view(): { zoom: number } }; __before?: boolean };
const deskOf = (page: Page) => page.evaluate(() => (window as unknown as Partial<Hook>).__workforces?.myDeskId() ?? null);
const freeDesks = (page: Page) => page.evaluate(() => (window as unknown as Partial<Hook>).__workforces?.freeDeskIds().length ?? -1);

test.describe("as plantas do escritório (#126)", () => {
  let dir: string;
  const apps: ElectronApplication[] = [];
  const sockets: WebSocket[] = [];
  test.beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "wf-e2e-plantas-"));
  });
  test.afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.terminate();
    await Promise.all(apps.splice(0).map((app) => closeApp(app)));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  async function open(name: string, firstPort?: number) {
    const launched = await launchApp(dir, { name, size: SIZE, firstPort });
    apps.push(launched.app);
    return launched;
  }

  /** Cria a conta na tela de entrar e espera o mapa; a mesa fica por escolher. */
  async function createAccount(page: Page, name: string): Promise<void> {
    await expect(page.getByText(`Entrar como ${name}`)).toBeVisible({ timeout: START_MS });
    await page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForFunction(() => (window as unknown as Partial<Hook>).__workforces?.choosing() === true, undefined, { timeout: PAGE_MS });
  }

  test("criar com outra planta, trocar com gente dentro, e a que não cabe é recusada", async () => {
    test.setTimeout(300_000);
    const port = await freePort();
    const { page: ana, dataDir } = await open("ana", port);
    const radio = (name: string | RegExp) => ana.getByRole("radio", { name });
    const preview = ana.locator(".previa-planta");
    const savedDesign = () => (JSON.parse(readFileSync(join(dataDir, "host.json"), "utf8")) as { design: unknown }).design;

    // 1. Criar: começa em Clássica + Corporativo + carpete cinza, e a prévia acompanha cada escolha.
    await ana.getByRole("button", { name: "Criar escritório" }).click();
    await expect(radio(/^Clássica/)).toBeChecked();
    await expect(radio(/^Corporativo/)).toBeChecked();
    await expect(radio("Carpete cinza")).toBeChecked();
    await expect(preview).toHaveAttribute("src", "/plans/classic-corporate.png");
    await radio(/^Salas/).click();
    await radio(/^Estúdio/).click();
    await expect(radio("Cimento queimado")).toBeChecked();
    await radio("Carpete azul").click();
    await expect(preview).toHaveAttribute("src", "/plans/rooms-studio.png");
    await expect(preview).toHaveCSS("background-image", /floor-carpet-blue\.png/);
    await ana.getByRole("textbox", { name: "Nome do escritório" }).fill("Escritório da ana");
    await ana.getByRole("button", { name: "Criar e entrar" }).click();
    await createAccount(ana, "ana");
    expect(await freeDesks(ana)).toBe(PLAN_DESKS.rooms);
    expect(savedDesign()).toEqual({ plan: "rooms", look: "studio", floor: "carpet-blue" });
    await pickFirstFreeDesk(ana);

    // 2. Bia fica com a mesa 9, noutra sala, e ana vai sozinha até ela pelo nome: passa pelas portas das duas salas.
    const { page: bia, dataDir: biaDir } = await open("bia");
    await bia.getByRole("button", { name: "Entrar num escritório" }).click();
    await bia.getByRole("textbox", { name: "IP" }).fill("127.0.0.1");
    await bia.getByRole("textbox", { name: "Porta" }).fill(String(port));
    await bia.getByRole("button", { name: "Continuar" }).click();
    await createAccount(bia, "bia");
    const desk = (await bia.evaluate(() => (window as unknown as Hook).__workforces.deskScreenPoint("mesa-9")))!;
    await bia.mouse.click(desk.x, desk.y);
    await expect.poll(() => deskOf(bia)).toBe("mesa-9");
    await bia.locator(".chat-button").waitFor();
    await walkTo(bia, { x: 448, y: 390 }, ["x"]);
    await walkTo(bia, { x: 448, y: 500 }, ["y"]);
    await walkTo(ana, { x: 736, y: 390 }, ["x"]);
    await walkTo(ana, { x: 736, y: 210 }, ["y"]);
    await waitArrived(ana, "bia", (await positionOf(bia, "bia"))!);
    await ana.locator(".office-online").click();
    await ana.getByRole("button", { name: /^bia/ }).click();
    await expect
      .poll(
        async () => {
          const [me, her] = [(await positionOf(ana, "ana"))!, (await positionOf(ana, "bia"))!];
          return me.y > 448 && Math.hypot(me.x - her.x, me.y - her.y) < 80;
        },
        { timeout: 40_000 },
      )
      .toBe(true);

    // 3. Bia deixa um post-it no quadro da sala de reunião.
    await walkTo(bia, { x: 448, y: 390 }, ["y"]);
    await walkTo(bia, { x: 1024, y: 390 }, ["x"]);
    await walkTo(bia, { x: 1024, y: 236 }, ["y"]);
    const board = bia.getByRole("dialog", { name: "Quadro branco" });
    await openWallBoard(bia);
    await board.getByRole("button", { name: "Novo post-it (amarelo)" }).click();
    const surface = (await bia.locator(".board-surface").boundingBox())!;
    await bia.mouse.click(surface.x + surface.width / 2, surface.y + surface.height / 2);
    await expect(board.locator("textarea.board-note-editor")).toBeFocused();
    await board.locator("textarea.board-note-editor").fill("Pauta da sprint");
    await bia.keyboard.press("Escape");
    await expect(board.locator(".board-note-body")).toContainText("Pauta da sprint");
    await bia.keyboard.press("Escape");
    await expect(board).toHaveCount(0);

    /** Escolhe em Configurar e salva, com bia conectada. */
    const save = async (choice: RegExp) => {
      await bia.evaluate(() => void ((window as unknown as Hook).__before = true));
      await ana.getByRole("button", { name: "Configurar" }).click();
      await expect(ana.getByRole("textbox", { name: "Nome do escritório" })).toHaveValue("Escritório da ana");
      await radio(choice).click();
      if (choice.source.includes("Compacta")) await expect(ana.getByText("Esta planta tem 4 mesas, e a de agora tem 10.")).toBeVisible();
      await ana.getByRole("button", { name: "Salvar" }).click();
    };
    /** Salva a troca e espera a página de bia recarregar sozinha, já com mesa. */
    const change = async (choice: RegExp) => {
      await save(choice);
      await expect(ana.getByRole("button", { name: "Desligar" })).toBeVisible({ timeout: START_MS });
      await bia.waitForFunction(
        () => {
          const page = window as unknown as Partial<Hook>;
          return page.__before === undefined && page.__workforces?.myDeskId() != null;
        },
        undefined,
        { timeout: PAGE_MS },
      );
      await expect(bia.locator(".office-status .who")).toHaveText("bia");
    };
    const leave = async () => {
      await ana.keyboard.press("Escape");
      if (await ana.getByRole("button", { name: "Sair do escritório", exact: true }).count() === 0) await ana.keyboard.press("Escape");
      await ana.getByRole("button", { name: "Sair do escritório", exact: true }).click();
      await ana.getByRole("button", { name: "Meu escritório" }).click();
    };
    const enter = async () => {
      await ana.getByRole("button", { name: "Entrar", exact: true }).click();
      await ana.waitForFunction(() => (window as unknown as Partial<Hook>).__workforces?.myDeskId() != null, undefined, { timeout: PAGE_MS });
    };

    // 4. Compacta: a mesa 9 deixa de existir, e bia passa para a primeira livre sem escolher; o quadro continua igual.
    await leave();
    await change(/^Compacta/);
    expect([await deskOf(bia), await freeDesks(bia)]).toEqual(["mesa-2", PLAN_DESKS.compact - 2]);
    await bia.locator(".chat-button").waitFor();
    await walkTo(bia, { x: 512, y: 236 });
    await openWallBoard(bia);
    await expect(board.locator(".board-note-body")).toContainText("Pauta da sprint");
    await bia.keyboard.press("Escape");
    await enter();
    expect(await deskOf(ana)).toBe("mesa-1");
    await leave();

    // 5. Só o visual: ninguém muda de mesa.
    await change(/^Acolhedor/);
    expect([await deskOf(bia), await freeDesks(bia)]).toEqual(["mesa-2", PLAN_DESKS.compact - 2]);

    // 6. Com cinco pessoas com mesa, a Compacta não serve: o motivo aparece, e o escritório continua ligado na de antes.
    await change(/^Salas/);
    const ca = (JSON.parse(readFileSync(join(biaDir, "offices.json"), "utf8")) as { offices: { anchor: string }[] }).offices[0]!.anchor;
    for (const name of ["caio", "duda", "eva"]) sockets.push(await joinOnly(port, ca, name));
    await expect.poll(() => freeDesks(bia)).toBe(PLAN_DESKS.rooms - 5);
    await save(/^Compacta/);
    await expect(ana.getByRole("alert")).toContainText("Não dá para usar a planta Compacta: 5 pessoas têm mesa, e ela só tem 4. O escritório continua na planta Salas.", { timeout: START_MS });
    expect(savedDesign()).toEqual({ plan: "rooms", look: "cozy", floor: "carpet-blue" });
    await ana.getByRole("button", { name: "Voltar" }).click();
    await enter();
    expect([await deskOf(ana), await freeDesks(ana)]).toEqual(["mesa-1", PLAN_DESKS.rooms - 5]);
    // O mapa é o mesmo: bia reconecta sem recarregar.
    await expect.poll(() => freeDesks(bia)).toBe(PLAN_DESKS.rooms - 5);
    expect(await bia.evaluate(() => (window as unknown as Hook).__before)).toBe(true);

    // 7. O reinício do passo 6 derrubou caio, duda e eva, que não voltam: fora do escritório, ainda com mesa. Expulsar caio pelo
    // botão direito na mesa dele libera a vaga que faltava, e a Compacta passa a caber (#164).
    await expect.poll(() => positionOf(ana, "caio")).toBeNull();
    await ana.keyboard.press("-");
    await expect.poll(() => ana.evaluate(() => (window as unknown as Hook).__workforces.view().zoom)).toBe(1);
    const caioDesk = (await ana.evaluate(() => (window as unknown as Hook).__workforces.deskScreenPoint("mesa-3")))!;
    await ana.mouse.click(caioDesk.x, caioDesk.y, { button: "right" });
    await ana.getByRole("group", { name: "Mesa de caio" }).getByRole("button", { name: "Expulsar caio" }).click();
    await ana.getByRole("dialog", { name: "Expulsar caio?" }).getByRole("button", { name: "Expulsar", exact: true }).click();
    await expect.poll(() => freeDesks(ana)).toBe(PLAN_DESKS.rooms - 4);
    await leave();
    await change(/^Compacta/);
    expect([await deskOf(bia), await freeDesks(bia)]).toEqual(["mesa-2", 0]);
    expect(savedDesign()).toEqual({ plan: "compact", look: "cozy", floor: "carpet-blue" });
  });

  /** Da entrada até a sala de reunião de cada planta, passando pela porta. */
  const WAYS: Record<OfficePlan, [number, number, "x" | "y"][]> = {
    classic: [[530, 284, "x"], [530, 424, "y"], [992, 424, "x"], [992, 240, "y"]],
    compact: [[512, 400, "x"], [512, 236, "y"]],
    open: [[680, 424, "y"], [928, 424, "x"], [928, 262, "y"]],
    rooms: [[1024, 390, "x"], [1024, 236, "y"]],
  };
  for (const [plan, way] of Object.entries(WAYS) as [OfficePlan, (typeof WAYS)[OfficePlan]][]) {
    test(`${plan}: escolher a mesa, entrar na sala de reunião e fechar a reunião`, async () => {
      const office = await startOffice({ mapFile: join(MAPS, `${plan}-corporate.tmj`) });
      try {
        const ana = await office.login(await office.account("ana"), SIZE, undefined, { pickDesk: false });
        expect(await freeDesks(ana)).toBe(PLAN_DESKS[plan]);
        await pickFirstFreeDesk(ana);
        for (const [x, y, axis] of way) await walkTo(ana, { x, y }, [axis]);
        await openTv(ana);
        await ana.getByRole("button", { name: "Iniciar reunião" }).click();
        await ana.getByRole("button", { name: "Fechar a sala" }).click();
        await expect(ana.getByRole("button", { name: "Abrir a sala" })).toBeVisible();
      } finally {
        await office.stop();
      }
    });
  }
});

/** Uma pessoa que só ocupa uma mesa, sem o app: sem pedir para escolher, o servidor dá a primeira livre. `ca`: o certificado do escritório. */
async function joinOnly(port: number, ca: string, name: string): Promise<WebSocket> {
  // Como o app: vale o certificado do escritório, e não o nome nele.
  const tls = { ca, checkServerIdentity: () => undefined };
  const session = await new Promise<string>((resolve, reject) => {
    const sent = request(`https://127.0.0.1:${port}/api/join`, { method: "POST", ...tls, headers: { "content-type": "application/json" } }, (response) => {
      response.resume();
      const cookie = response.headers["set-cookie"]?.[0]?.split(";")[0];
      if (response.statusCode === 201 && cookie) resolve(cookie.slice(cookie.indexOf("=") + 1));
      else reject(new Error(`o escritório não aceitou ${name} (${response.statusCode})`));
    });
    sent.once("error", reject);
    sent.end(JSON.stringify({ name, password: PASSWORD }));
  });
  const socket = new WebSocket(`wss://127.0.0.1:${port}/ws/client`, { ...tls, headers: { authorization: `Bearer ${session}` } });
  await new Promise<void>((resolve, reject) => {
    socket.once("message", () => resolve());
    socket.once("error", reject);
    socket.once("close", (code) => reject(new Error(`o escritório fechou a conexão de ${name} (${code})`)));
  });
  return socket;
}
