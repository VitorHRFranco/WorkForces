import { connect, createServer, type AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { PROTOCOL_VERSION } from "@workforces/protocol";
import { PASSWORD, startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { choosing(): boolean; myDeskId(): string | null; deskScreenPoint(id: string): { x: number; y: number } | null } };

test("a primeira entrada pede a mesa; dá para voltar sem escolher, e escolher entra de fato (#68)", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana, undefined, undefined, { pickDesk: false });
  await expect(page.getByText("Escolha sua mesa: clique numa mesa livre.")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as Hook).__workforces.choosing())).toBe(true);
  // Escolhendo, o painel de pessoas fica desligado (#69), e sozinha a linha não diz "0 pessoas online".
  const online = page.locator(".office-online");
  await expect(online).toBeDisabled();
  await expect(online).toHaveText("ninguém online");

  // Sem escolher, volta aos escritórios.
  await page.getByRole("button", { name: "Voltar aos escritórios" }).click();
  await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();

  // De novo: clicar numa mesa livre entra.
  await page.getByRole("button", { name: /^Continuar/ }).click();
  await page.waitForFunction(() => "__workforces" in window && (window as unknown as Hook).__workforces.choosing());
  const point = (await page.evaluate(() => (window as unknown as Hook).__workforces.deskScreenPoint("mesa-3")))!;
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.myDeskId())).toBe("mesa-3");
  await expect(page.getByText("Escolha sua mesa: clique numa mesa livre.")).toBeHidden();
  await expect(online).toBeEnabled();
  await expect(online).toHaveText("1 pessoa online");
});

test("escritório cheio avisa logo depois do Continuar, sem pedir a senha, e a lista mostra a lotação (#70)", async () => {
  // As mesas que sobraram ganham dono (conexões sem o app, que pegam a primeira livre como o app antigo).
  const free = office.map.desks.length - (await fetchOccupancy()).desksTaken;
  for (let i = 0; i < free; i++) await office.connect(await office.account(`lotacao-${i}`));
  expect((await fetchOccupancy()).desksTaken).toBe(office.map.desks.length);

  // Quem tem mesa mas entra de outro computador (o app não lembra a conta): vê o aviso e ainda consegue entrar.
  const { page } = await office.launchApp({ name: "lotacao-0" });
  await page.getByRole("button", { name: "Entrar num escritório" }).click();
  const address = new URL(office.url);
  await page.getByRole("textbox", { name: "IP" }).fill(`http://${address.hostname}`);
  await page.getByRole("textbox", { name: "Porta" }).fill(address.port);
  await page.getByRole("button", { name: "Continuar" }).click();

  const card = page.getByRole("alert").filter({ hasText: "Escritório cheio" });
  await expect(card).toContainText(`todas as ${office.map.desks.length} mesas têm dono`);
  await expect(page.getByRole("textbox", { name: "Senha" })).toBeHidden();
  // Sem conta ainda, só as mesas: quantas pessoas estão online é só para quem tem conta aqui (#70).
  await expect(page.locator(".login-lotacao")).toHaveText(`${office.map.desks.length}/${office.map.desks.length} mesas`);
  await page.getByRole("button", { name: "Já tenho mesa aqui" }).click();
  // O foco não se perde: vai para a senha.
  await expect(page.getByRole("textbox", { name: "Senha" })).toBeFocused();
  await page.getByRole("textbox", { name: "Senha" }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForFunction(() => "__workforces" in window);
  expect(await page.evaluate(() => (window as unknown as Hook).__workforces.choosing())).toBe(false);

  // A lista de escritórios mostra a lotação e o selo.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sair do escritório", exact: true }).click();
  await page.getByRole("button", { name: "Escritórios", exact: true }).click();
  const item = page.locator(".office-item");
  await expect(item).toContainText(`${office.map.desks.length}/${office.map.desks.length} mesas`);
  await expect(item.locator(".office-cheio")).toHaveText("Cheio");
});

test("num escritório de outra versão, não entra, diz para atualizar e deixa voltar aos escritórios (#126)", async () => {
  // Um intermediário troca a versão que o escritório diz ter, no mesmo tamanho: o resto passa igual.
  const proxy = createServer((app) => {
    const server = connect(Number(new URL(office.url).port), "127.0.0.1");
    app.pipe(server);
    server.on("data", (chunk) => app.write(Buffer.from(chunk.toString("latin1").replace(`"protocol":${PROTOCOL_VERSION}`, `"protocol":${PROTOCOL_VERSION - 1}`), "latin1")));
    for (const [one, other] of [[app, server], [server, app]] as const) one.on("error", () => other.destroy()).on("close", () => other.destroy());
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const { page } = await office.launchApp({ name: "lotacao-0" });
    await page.getByRole("button", { name: "Entrar num escritório" }).click();
    await page.getByRole("textbox", { name: "IP" }).fill("http://127.0.0.1");
    await page.getByRole("textbox", { name: "Porta" }).fill(String((proxy.address() as AddressInfo).port));
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Já tenho mesa aqui" }).click();
    await page.getByRole("textbox", { name: "Senha" }).fill(PASSWORD);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByText("Este app e o escritório estão em versões diferentes. Atualize o WorkForces ou peça para atualizarem o servidor.")).toBeVisible();
    await page.getByRole("button", { name: "Voltar aos escritórios" }).click();
    await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();
  } finally {
    proxy.close();
  }
});

async function fetchOccupancy(): Promise<{ online: number; desksTaken: number; desksTotal: number }> {
  return ((await (await fetch(new URL("/api/health", office.url))).json()) as { occupancy: { online: number; desksTaken: number; desksTotal: number } }).occupancy;
}
