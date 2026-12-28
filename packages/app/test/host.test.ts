import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TODAY_DESIGN, designFile, type HostAddressInfo, type HostSettingsInput, type HostState, type OfficeDesign } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Host } from "../src/host/host.js";
import type { ServerLaunch, ServerStart } from "../src/host/server-process.js";
import { HostSettingsStore } from "../src/host/settings.js";
import type { MapResult, PortMapper } from "../src/host/wan.js";
import { setAppLanguage } from "../src/i18n.js";

// Estes testes conferem as mensagens em português (o app segue o idioma escolhido; o padrão é o inglês).
setAppLanguage("pt-BR");

const PIN = "P".repeat(43);
const READY: ServerStart = { ok: true, pin: PIN, anchor: "PEM" };
const NODE = "C:\\node\\node.exe";
const ENTRY = "C:\\app\\server\\dist\\embedded.js";

const WIFI: HostAddressInfo = { address: "192.168.0.10", label: "Wi-Fi · 192.168.0.10", kind: "lan" };
const WIFI_NEW: HostAddressInfo = { address: "192.168.0.20", label: "Wi-Fi · 192.168.0.20", kind: "lan" };
const HAMACHI: HostAddressInfo = { address: "25.1.2.3", label: "Hamachi · 25.1.2.3", kind: "vpn" };

const LAN: HostSettingsInput = { name: "Loja", mode: "lan", lanAddress: "192.168.0.10", officePassword: null, design: TODAY_DESIGN };
const WAN: HostSettingsInput = { name: "Loja", mode: "wan", lanAddress: "192.168.0.10", officePassword: null, design: TODAY_DESIGN };
const PORT_BUSY = "A porta 4600 está ocupada por outro programa.";

/** O servidor embutido de mentira: registra o que o `Host` pede e responde o que o teste mandar. */
class FakeServer {
  readonly calls: string[] = [];
  readonly launches: ServerLaunch[] = [];
  readonly results: ServerStart[] = [];
  /** Quem o app disse que é o dono, com o servidor no ar. */
  readonly owners: string[] = [];
  private readonly exitListeners: Array<() => void> = [];
  private held: { release(): void } | null = null;

  start(launch: ServerLaunch): Promise<ServerStart> {
    this.calls.push("start");
    this.launches.push(launch);
    const result = this.results.shift() ?? READY;
    if (!this.held) return Promise.resolve(result);
    return new Promise((resolve) => (this.held = { release: () => resolve(result) }));
  }

  async stop(): Promise<void> {
    this.calls.push("stop");
  }

  setOwner(name: string): void {
    this.owners.push(name);
  }

  onExit(listener: () => void): void {
    this.exitListeners.push(listener);
  }

  /** O próximo `start` só responde quando o teste soltar. */
  hold(): () => void {
    this.held = { release: () => {} };
    return () => {
      const held = this.held;
      this.held = null;
      held?.release();
    };
  }

  crash(): void {
    for (const listener of this.exitListeners) listener();
  }
}

/** O roteador de mentira: anota "open" e "close" na mesma lista do servidor, para conferir a ordem. */
class FakePortMapper implements PortMapper {
  readonly ports: number[] = [];
  result: MapResult = { ok: true, via: "upnp", externalIp: "203.0.113.7" };

  constructor(private readonly calls: string[]) {}

  async open(port: number): Promise<MapResult> {
    this.calls.push("open");
    this.ports.push(port);
    return this.result;
  }

  async close(): Promise<void> {
    this.calls.push("close");
  }
}

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-hostrun-"));
  file = join(dir, "host.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function setup(options: { node?: string | null; addresses?: HostAddressInfo[]; local?: boolean; busy?: number[] } = {}) {
  const server = new FakeServer();
  const portMapper = new FakePortMapper(server.calls);
  const states: HostState[] = [];
  const network = { list: options.addresses ?? [WIFI, HAMACHI] };
  /** O que o `Host` conferiu em 127.0.0.1: o endereço e o pino. */
  const confirmed: Array<[string, string]> = [];
  /** Roda no meio da conferência do loopback (para simular o servidor caindo ali). */
  const hooks: { duringConfirm: (() => void) | null } = { duringConfirm: null };
  /** true: outro programa segura a pasta do escritório, e apagar falha. */
  const disk = { locked: false };
  /** Os pinos cujas contas salvas o `Host` mandou esquecer; `locked`: a lista de escritórios não grava. */
  const accounts = { forgotten: [] as string[], locked: false };
  const host = new Host({
    settings: HostSettingsStore.load(file, () => {}),
    server,
    portMapper,
    findNode: async () => (options.node === undefined ? NODE : options.node),
    addresses: () => network.list,
    confirmLocal: async (url, pin) => {
      confirmed.push([url, pin]);
      hooks.duringConfirm?.();
      return options.local ?? true;
    },
    isPortFree: async (port) => !(options.busy ?? []).includes(port),
    firstPort: 4600,
    entry: ENTRY,
    mapFile: (design) => `/x/${designFile(design)}`,
    dataDir: join(dir, "office"),
    forgetAccounts: (pin) => {
      server.calls.push("forget");
      if (accounts.locked) throw new Error("EPERM: operation not permitted, rename");
      accounts.forgotten.push(pin);
    },
    removeDir: async (path) => {
      server.calls.push("removeDir");
      if (disk.locked) throw new Error("EBUSY: resource busy or locked");
      rmSync(path, { recursive: true, force: true });
    },
    emit: (status) => states.push(status.state),
    log: () => {},
  });
  return { host, server, portMapper, states, network, confirmed, hooks, disk, accounts };
}

const saved = () => HostSettingsStore.load(file, () => {}).get();

describe("Host: corridas (#17)", () => {
  it("o servidor cai durante a conferência do loopback: fica desligado, sem voltar a ligado", async () => {
    const { host, server, hooks } = setup();
    await host.configure(LAN);
    hooks.duringConfirm = () => server.crash();
    const result = await host.turnOn();
    expect(result.ok).toBe(false);
    expect(host.status()).toMatchObject({ state: "off", error: "O escritório desligou sozinho. Ligue de novo." });
  });

  it("ligar → desligar → ligar com o primeiro ainda na fila: o último ligar sobe o servidor de novo", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    const release = server.hold();
    const first = host.turnOn();
    const off = host.turnOff();
    const second = host.turnOn();
    expect(second).not.toBe(first);
    release();
    await Promise.all([first, off, second]);
    expect(server.calls).toEqual(["start", "stop", "start"]);
    expect(host.status().state).toBe("on");
  });

  it("desligar → ligar → desligar (a saída do app): o último desligar vem depois do ligar", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    await host.turnOn();
    const release = server.hold();
    const off = host.turnOff();
    const on = host.turnOn();
    const offAgain = host.turnOff();
    expect(offAgain).not.toBe(off);
    release();
    await Promise.all([off, on, offAgain]);
    expect(host.status().state).toBe("off");
  });

  it("dois ligar seguidos, sem nada entre eles, sobem um servidor só", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    const a = host.turnOn();
    const b = host.turnOn();
    expect(b).toBe(a);
    await a;
    expect(server.calls).toEqual(["start"]);
  });
});

describe("Host", () => {
  it("sem escritório criado, ligar pede para criar", async () => {
    const { host, server } = setup();
    expect(await host.turnOn()).toEqual({ ok: false, error: "Crie o escritório primeiro." });
    expect(server.calls).toEqual([]);
    expect(host.status()).toMatchObject({ created: false, state: "off", settings: null });
    expect(host.hostedPin()).toBeNull();
    expect(host.localUrl()).toBeNull();
  });

  it("configure recusa nome inválido e endereço que não é deste computador; a entrada válida cria o host.json sem ligar", async () => {
    const { host, server } = setup();
    const badName = "O nome do escritório precisa ter de 1 a 40 caracteres, numa linha só, sem caracteres de controle.";
    expect(await host.configure({ ...LAN, name: "   " })).toEqual({ ok: false, error: badName });
    expect(await host.configure({ ...LAN, name: "a".repeat(41) })).toEqual({ ok: false, error: badName });
    expect(await host.configure({ ...LAN, lanAddress: "10.9.9.9" })).toEqual({
      ok: false,
      error: "Esse endereço não é de nenhuma rede deste computador. Escolha um da lista.",
    });
    expect(existsSync(file)).toBe(false);
    const result = await host.configure(LAN);
    expect(result).toEqual({ ok: true, status: expect.objectContaining({ created: true, state: "off", settings: { name: "Loja", mode: "lan", port: 4600, lanAddress: "192.168.0.10", hasOfficePassword: false, design: TODAY_DESIGN } }) });
    expect(existsSync(file)).toBe(true);
    expect(host.status().created).toBe(true);
    expect(host.localUrl()).toBe("https://127.0.0.1:4600");
    expect(server.calls).toEqual([]);
  });

  it("sem Node, diz o que instalar e não sobe nada", async () => {
    const { host, server } = setup({ node: null });
    await host.configure(LAN);
    expect(await host.turnOn()).toEqual({
      ok: false,
      error: "Para hospedar, instale o Node.js 22.12 ou mais novo (o mesmo que os agentes usam) e tente de novo.",
    });
    expect(server.calls).toEqual([]);
    expect(host.status().state).toBe("off");
  });

  it("porta ocupada: diz qual porta, marca portBusy e não troca de porta sozinho", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    server.results.push({ ok: false, error: "port-in-use" });
    expect(await host.turnOn()).toEqual({ ok: false, error: PORT_BUSY });
    expect(host.status()).toMatchObject({ state: "off", error: PORT_BUSY, portBusy: true, inviteOrigin: null });
    expect(saved()).toMatchObject({ port: 4600 });
  });

  it("Usar outra porta: sai da porta salva para a seguinte livre, grava e liga", async () => {
    const { host, server } = setup({ busy: [4601] });
    await host.configure(LAN);
    server.results.push({ ok: false, error: "port-in-use" });
    await host.turnOn();
    expect(await host.useAnotherPort()).toEqual({ ok: true, pin: PIN, anchor: "PEM" });
    expect(saved()).toMatchObject({ port: 4602 });
    expect(server.launches[1]).toMatchObject({ port: 4602, publicUrl: "https://192.168.0.10:4602" });
    expect(host.status()).toMatchObject({ state: "on", portBusy: false, error: null });
  });

  it("ao criar, a porta é escolhida pelo app: a primeira livre a partir da 4600", async () => {
    const { host } = setup({ busy: [4600] });
    await host.configure(LAN);
    expect(host.status().settings).toEqual({ name: "Loja", mode: "lan", port: 4601, lanAddress: "192.168.0.10", hasOfficePassword: false, design: TODAY_DESIGN });
    expect(host.localUrl()).toBe("https://127.0.0.1:4601");
  });

  it("editar não troca a porta, mesmo que a 4600 tenha ficado livre", async () => {
    const { host } = setup({ busy: [4600] });
    await host.configure(LAN);
    await host.configure({ ...LAN, mode: "wan" });
    expect(saved()).toMatchObject({ port: 4601, mode: "wan" });
  });

  it("sem porta livre ao criar, diz a partir de qual porta procurou e não cria", async () => {
    const { host } = setup({ busy: Array.from({ length: 100 }, (_, i) => 4600 + i) });
    expect(await host.configure(LAN)).toEqual({ ok: false, error: "Não achei uma porta livre a partir de 4600." });
    expect(existsSync(file)).toBe(false);
  });

  it("outro programa só em 127.0.0.1 na porta (Windows deixa o bind em 0.0.0.0): o servidor para e a tela diz porta em uso", async () => {
    const { host, server, confirmed } = setup({ local: false });
    await host.configure(LAN);
    const error = PORT_BUSY;
    expect(await host.turnOn()).toEqual({ ok: false, error });
    expect(confirmed).toEqual([["https://127.0.0.1:4600", PIN]]);
    expect(server.calls).toEqual(["start", "stop"]);
    expect(host.status()).toMatchObject({ state: "off", error, inviteOrigin: null });
    // Nada fica valendo de um servidor que o anfitrião não alcança.
    expect(saved()).toMatchObject({ pin: null, lastInviteHost: null });
  });

  it("o loopback confere com o pino: liga como sempre", async () => {
    const { host, server, confirmed } = setup();
    await host.configure(LAN);
    expect(await host.turnOn()).toEqual({ ok: true, pin: PIN, anchor: "PEM" });
    expect(confirmed).toEqual([["https://127.0.0.1:4600", PIN]]);
    expect(server.calls).toEqual(["start"]);
    expect(host.status()).toMatchObject({ state: "on", inviteOrigin: "https://192.168.0.10:4600", error: null });
  });

  it("LAN: o convite leva o endereço escolhido; o pino e o endereço são gravados depois do ready", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    const release = server.hold();
    const turning = host.turnOn();
    await vi.waitFor(() => expect(server.calls).toEqual(["start"]));
    expect(host.status().state).toBe("starting");
    expect(saved()).toMatchObject({ pin: null, lastInviteHost: null });
    release();
    expect(await turning).toEqual({ ok: true, pin: PIN, anchor: "PEM" });
    expect(server.launches).toEqual([
      { node: NODE, entry: ENTRY, host: "0.0.0.0", port: 4600, publicUrl: "https://192.168.0.10:4600", dataDir: join(dir, "office"), mapFile: "/x/office.tmj", floor: null, officeName: "Loja", officePassword: null, admins: null },
    ]);
    expect(saved()).toMatchObject({ pin: PIN, lastInviteHost: "192.168.0.10:4600" });
    expect(host.hostedPin()).toBe(PIN);
    expect(host.status()).toMatchObject({ state: "on", inviteOrigin: "https://192.168.0.10:4600", addressChanged: null, error: null });
  });

  it("o endereço salvo sumiu: usa a sugestão e avisa que o endereço mudou", async () => {
    const { host, server, network } = setup();
    await host.configure(LAN);
    await host.turnOn();
    await host.turnOff();
    network.list = [HAMACHI, WIFI_NEW];
    await host.turnOn();
    expect(server.launches[1]!.publicUrl).toBe("https://192.168.0.20:4600");
    expect(host.status().addressChanged).toEqual({ from: "192.168.0.10:4600", to: "192.168.0.20:4600" });
    expect(saved()).toMatchObject({ lanAddress: "192.168.0.10", lastInviteHost: "192.168.0.20:4600" });
  });

  it("trocar só a porta também avisa que o endereço mudou (#17)", async () => {
    const { host } = setup({ busy: [4601] });
    await host.configure(LAN);
    await host.turnOn();
    await host.useAnotherPort();
    expect(host.status().addressChanged).toEqual({ from: "192.168.0.10:4600", to: "192.168.0.10:4602" });
  });

  it("host.json de antes (só o IP): o mesmo IP não avisa nada; daí em diante grava com a porta", async () => {
    const { host } = setup();
    await host.configure(LAN);
    const store = HostSettingsStore.load(file, () => {});
    store.save({ ...store.get()!, lastInviteHost: "192.168.0.10" });
    await host.turnOn();
    expect(host.status().addressChanged).toBeNull();
    expect(saved()).toMatchObject({ lastInviteHost: "192.168.0.10:4600" });
  });

  it("sem rede nenhuma: sobe em 127.0.0.1 e avisa que só este computador alcança", async () => {
    const { host, server } = setup({ addresses: [] });
    await host.configure({ ...LAN, lanAddress: null });
    expect((await host.turnOn()).ok).toBe(true);
    expect(server.launches[0]!.publicUrl).toBe("https://127.0.0.1:4600");
    expect(host.status()).toMatchObject({ state: "on", error: "Este computador não está em nenhuma rede. Só ele alcança o escritório." });
  });

  it("ligar duas vezes seguidas sobe um servidor só", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    const [first, second] = await Promise.all([host.turnOn(), host.turnOn()]);
    expect(first).toEqual(second);
    expect((await host.turnOn()).ok).toBe(true);
    expect(server.calls).toEqual(["start"]);
  });

  it("desligar para o servidor e o estado vira off", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    await host.turnOn();
    await host.turnOff();
    expect(server.calls).toEqual(["start", "stop"]);
    expect(host.status()).toMatchObject({ state: "off", inviteOrigin: null });
  });

  it("o servidor saiu sozinho: estado off e o aviso para ligar de novo", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    await host.turnOn();
    server.crash();
    expect(host.status()).toMatchObject({ state: "off", error: "O escritório desligou sozinho. Ligue de novo." });
    expect((await host.turnOn()).ok).toBe(true);
    expect(server.calls).toEqual(["start", "start"]);
  });

  it("configure com o escritório ligado reinicia com o endereço novo", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    await host.turnOn();
    const result = await host.configure({ ...LAN, lanAddress: "25.1.2.3" });
    expect(result).toEqual({ ok: true, status: expect.objectContaining({ state: "on", inviteOrigin: "https://25.1.2.3:4600" }) });
    expect(server.calls).toEqual(["start", "stop", "start"]);
    expect(server.launches[1]).toMatchObject({ port: 4600, publicUrl: "https://25.1.2.3:4600" });
    expect(host.localUrl()).toBe("https://127.0.0.1:4600");
  });

  it("a senha do escritório vai ao servidor e nunca ao status; trocar reinicia, null mantém e vazio tira (#42)", async () => {
    const { host, server } = setup();
    await host.configure({ ...LAN, officePassword: "segredo-do-time" });
    expect(JSON.stringify(host.status())).not.toContain("segredo");
    expect(host.status().settings?.hasOfficePassword).toBe(true);
    await host.turnOn();
    expect(server.launches[0]).toMatchObject({ officePassword: "segredo-do-time" });
    await host.configure({ ...LAN, officePassword: null });
    expect(server.calls).toEqual(["start"]);
    expect(saved()).toMatchObject({ officePassword: "segredo-do-time" });
    await host.configure({ ...LAN, officePassword: "outro-segredo" });
    expect(server.calls).toEqual(["start", "stop", "start"]);
    expect(server.launches[1]).toMatchObject({ officePassword: "outro-segredo" });
    await host.configure({ ...LAN, officePassword: "" });
    expect(saved()).toMatchObject({ officePassword: null });
    expect(host.status().settings?.hasOfficePassword).toBe(false);
  });

  it("a conta do anfitrião vira o admin do servidor embutido na hora, e no próximo ligar vem no WF_ADMINS (#42, #127)", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    await host.turnOn();
    expect(server.launches[0]).toMatchObject({ admins: null });
    host.setHostAccount("ana");
    expect(saved()).toMatchObject({ hostAccount: "ana" });
    // Já nesta vez (#127): quem acabou de criar o escritório decora sem desligar e ligar.
    expect(server.owners).toEqual(["ana"]);
    await host.turnOff();
    await host.turnOn();
    expect(server.launches[1]).toMatchObject({ admins: "ana" });
  });

  it("depois da primeira, outra conta entrando por este computador não vira admin (#46)", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    host.setHostAccount("ana");
    host.setHostAccount("conta-de-teste");
    expect(saved()).toMatchObject({ hostAccount: "ana" });
    expect(server.owners).toEqual(["ana"]);
  });

  it("a conta do anfitrião que troca de nome continua admin: o host.json guarda o nome novo; outra conta não mexe", async () => {
    const { host } = setup();
    await host.configure(LAN);
    host.setHostAccount("ana");
    host.renameHostAccount("bia", "Outra");
    expect(saved()).toMatchObject({ hostAccount: "ana" });
    host.renameHostAccount("ana", "Chefe");
    expect(saved()).toMatchObject({ hostAccount: "Chefe" });
  });

  it("officePassword dá a senha guardada do escritório deste computador, sem os espaços das pontas", async () => {
    const { host } = setup();
    expect(host.officePassword()).toBeNull();
    await host.configure({ ...LAN, officePassword: "  segredo do time " });
    expect(host.officePassword()).toBe("segredo do time");
  });

  it("trocar o nome com o escritório ligado reinicia com o nome novo", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    await host.turnOn();
    await host.configure({ ...LAN, name: "Estúdio da Ana" });
    expect(server.calls).toEqual(["start", "stop", "start"]);
    expect(server.launches[1]).toMatchObject({ officeName: "Estúdio da Ana" });
    expect(host.status().settings?.name).toBe("Estúdio da Ana");
  });

  it("cada mudança de estado é emitida", async () => {
    const { host, states } = setup();
    await host.configure(LAN);
    states.length = 0;
    await host.turnOn();
    await host.turnOff();
    expect(states).toEqual(["starting", "on", "stopping", "off"]);
  });
});

describe("a planta do escritório (#126)", () => {
  const ROOMS: OfficeDesign = { plan: "rooms", look: "studio", floor: "carpet-blue" };
  const COMPACT: OfficeDesign = { plan: "compact", look: "corporate", floor: null };
  const TOO_SMALL: ServerStart = { ok: false, error: "plan-too-small", people: 6, desks: 4 };
  const REFUSED = "Não dá para usar a planta Compacta: 6 pessoas têm mesa, e ela só tem 4. O escritório continua na planta Salas. Para liberar uma mesa, entre no escritório, clique com o botão direito na mesa de quem não usa mais e escolha “Expulsar”.";

  it("o escritório abre com o mapa da planta e do visual, e com o piso escolhido", async () => {
    const { host, server } = setup();
    await host.configure({ ...LAN, design: ROOMS });
    await host.turnOn();
    expect(server.launches[0]).toMatchObject({ mapFile: "/x/rooms-studio.tmj", floor: "carpet-blue" });
    expect(host.status().settings?.design).toEqual(ROOMS);
    expect(saved()).toMatchObject({ design: ROOMS, designBefore: null });
  });

  it("trocar a planta, o visual ou o piso com o escritório ligado o reinicia; o piso que o visual já tem, não", async () => {
    const { host, server } = setup();
    await host.configure({ ...LAN, design: { ...ROOMS, floor: null } });
    await host.turnOn();
    await host.configure({ ...LAN, design: { ...ROOMS, floor: "concrete" } });
    expect(server.launches).toHaveLength(1);
    for (const design of [ROOMS, { ...ROOMS, look: "cozy" }, { ...COMPACT, look: "cozy" }] as const) {
      const before = server.launches.length;
      expect(await host.configure({ ...LAN, design })).toMatchObject({ ok: true });
      expect(server.launches).toHaveLength(before + 1);
      expect(saved()).toMatchObject({ design, designBefore: null });
    }
  });

  it("numa planta em que não cabe todo mundo, volta à de antes, religa nela e diz por quê", async () => {
    const { host, server } = setup();
    await host.configure({ ...LAN, design: ROOMS });
    await host.turnOn();
    server.results.push(TOO_SMALL);
    expect(await host.configure({ ...LAN, design: COMPACT })).toEqual({ ok: false, error: REFUSED });
    expect(server.launches.map((launch) => launch.mapFile)).toEqual(["/x/rooms-studio.tmj", "/x/compact-corporate.tmj", "/x/rooms-studio.tmj"]);
    expect(server.launches[2]).toMatchObject({ floor: "carpet-blue" });
    expect(host.status()).toMatchObject({ state: "on", error: REFUSED, settings: { design: ROOMS } });
    expect(saved()).toMatchObject({ design: ROOMS, designBefore: null });
    // Salvar outra coisa depois não repete o aviso.
    expect(await host.configure({ ...LAN, name: "Oficina", design: ROOMS })).toMatchObject({ ok: true, status: { error: null } });
  });

  it("trocada com o escritório desligado, a conferência é ao ligar: liga na de antes e mostra o motivo", async () => {
    const { host, server } = setup();
    await host.configure({ ...LAN, design: ROOMS });
    await host.turnOn();
    await host.turnOff();
    expect(await host.configure({ ...LAN, design: COMPACT })).toMatchObject({ ok: true });
    server.results.push(TOO_SMALL);
    expect(await host.turnOn()).toEqual({ ok: true, pin: PIN, anchor: "PEM", notice: REFUSED });
    expect(host.status()).toMatchObject({ state: "on", error: REFUSED, settings: { design: ROOMS } });
    // Já ligado, entrar não repete o aviso.
    expect(await host.turnOn()).toEqual({ ok: true, pin: PIN, anchor: "PEM" });
  });

  it("o app fechou antes de a planta nova subir: ao abrir de novo, a de antes ainda está guardada", async () => {
    const first = setup();
    await first.host.configure({ ...LAN, design: ROOMS });
    await first.host.turnOn();
    await first.host.turnOff();
    await first.host.configure({ ...LAN, design: COMPACT });
    // Outra escolha antes de ligar: quem vale continua sendo a última planta que subiu.
    await first.host.configure({ ...LAN, design: { ...COMPACT, look: "studio" } });
    expect(saved()).toMatchObject({ designBefore: ROOMS });
    const second = setup();
    second.server.results.push(TOO_SMALL);
    await second.host.turnOn();
    expect(second.host.status()).toMatchObject({ state: "on", error: REFUSED, settings: { design: ROOMS } });
  });

  it("escolher de volta a planta de antes, sem ter ligado na nova, não deixa troca pendente", async () => {
    const { host } = setup();
    await host.configure({ ...LAN, design: ROOMS });
    await host.turnOn();
    await host.turnOff();
    await host.configure({ ...LAN, design: COMPACT });
    await host.configure({ ...LAN, design: ROOMS });
    expect(saved()).toMatchObject({ design: ROOMS, designBefore: null });
  });

  it("sem planta de antes para voltar (o host.json se perdeu, as contas não), fica desligado e diz para escolher uma maior", async () => {
    const { host, server } = setup();
    await host.configure({ ...LAN, design: COMPACT });
    server.results.push(TOO_SMALL);
    const error = "Não dá para usar a planta Compacta: 6 pessoas têm mesa, e ela só tem 4. Escolha uma planta maior em “Configurar”.";
    expect(await host.turnOn()).toEqual({ ok: false, error });
    expect(host.status()).toMatchObject({ state: "off", error });
    expect(server.launches).toHaveLength(1);
  });

  it("uma falha que não é da planta (porta ocupada) não desfaz a troca", async () => {
    const { host, server } = setup();
    await host.configure({ ...LAN, design: ROOMS });
    await host.turnOn();
    await host.turnOff();
    await host.configure({ ...LAN, design: COMPACT });
    server.results.push({ ok: false, error: "port-in-use" });
    await host.turnOn();
    expect(saved()).toMatchObject({ design: COMPACT, designBefore: ROOMS });
    await host.useAnotherPort();
    expect(server.launches.at(-1)).toMatchObject({ mapFile: "/x/compact-corporate.tmj" });
    expect(saved()).toMatchObject({ design: COMPACT, designBefore: null });
  });

  it("outra troca enquanto a primeira sobe: o reinício usa a última, e a que subiu é a de voltar", async () => {
    const { host, server } = setup();
    await host.configure({ ...LAN, design: ROOMS });
    const release = server.hold();
    const turning = host.turnOn();
    await vi.waitFor(() => expect(server.launches).toHaveLength(1));
    const changing = host.configure({ ...LAN, design: COMPACT });
    await vi.waitFor(() => expect(saved()).toMatchObject({ design: COMPACT }));
    server.results.push(TOO_SMALL);
    release();
    await turning;
    expect(await changing).toEqual({ ok: false, error: REFUSED });
    expect(host.status()).toMatchObject({ state: "on", settings: { design: ROOMS } });
  });
});

describe("Host em WAN", () => {
  it("porta aberta com IP público: abre antes de subir e o convite leva o IP público", async () => {
    const { host, server, portMapper } = setup();
    await host.configure(WAN);
    expect((await host.turnOn()).ok).toBe(true);
    expect(server.calls).toEqual(["open", "start"]);
    expect(portMapper.ports).toEqual([4600]);
    expect(server.launches[0]!.publicUrl).toBe("https://203.0.113.7:4600");
    expect(host.status()).toMatchObject({
      state: "on",
      inviteOrigin: "https://203.0.113.7:4600",
      wan: { mapping: "mapped", via: "upnp", externalIp: "203.0.113.7", notPublic: false },
    });
  });

  it("o roteador informa 100.70.1.2 (CGNAT): avisa que não é público, o convite cai na LAN e o servidor sobe", async () => {
    const { host, server, portMapper } = setup();
    portMapper.result = { ok: true, via: "upnp", externalIp: "100.70.1.2" };
    await host.configure(WAN);
    expect((await host.turnOn()).ok).toBe(true);
    expect(server.launches[0]!.publicUrl).toBe("https://192.168.0.10:4600");
    expect(host.status()).toMatchObject({
      state: "on",
      inviteOrigin: "https://192.168.0.10:4600",
      wan: { mapping: "mapped", via: "upnp", externalIp: "100.70.1.2", notPublic: true },
    });
  });

  it.each(["no-gateway", "refused"] as const)("sem a porta aberta (%s): sobe pela LAN e o convite leva o endereço da rede local", async (reason) => {
    const { host, server, portMapper } = setup();
    portMapper.result = { ok: false, reason };
    await host.configure(WAN);
    expect((await host.turnOn()).ok).toBe(true);
    expect(server.launches[0]!.publicUrl).toBe("https://192.168.0.10:4600");
    expect(host.status()).toMatchObject({
      state: "on",
      inviteOrigin: "https://192.168.0.10:4600",
      wan: { mapping: reason, via: null, externalIp: null, notPublic: false },
    });
    expect(host.status()).not.toHaveProperty("usingLanFallback");
  });

  it("desligar fecha a porta no roteador depois de parar o servidor", async () => {
    const { host, server } = setup();
    await host.configure(WAN);
    await host.turnOn();
    await host.turnOff();
    expect(server.calls).toEqual(["open", "start", "stop", "close"]);
    expect(host.status()).toMatchObject({ state: "off", wan: null });
  });

  it("salvar na WAN (a tela manda null) guarda a rede escolhida antes, e ela vale de reserva sem IP público (#17)", async () => {
    const { host, portMapper } = setup({ addresses: [WIFI, HAMACHI] });
    portMapper.result = { ok: false, reason: "no-gateway" };
    await host.configure({ ...LAN, lanAddress: HAMACHI.address });
    await host.configure({ ...WAN, lanAddress: null });
    expect(saved()).toMatchObject({ mode: "wan", lanAddress: HAMACHI.address });
    expect((await host.turnOn()).ok).toBe(true);
    expect(host.status().inviteOrigin).toBe("https://25.1.2.3:4600");
  });

  it("trocar de WAN para LAN com o escritório ligado fecha a porta no roteador", async () => {
    const { host, server } = setup();
    await host.configure(WAN);
    await host.turnOn();
    await host.configure(LAN);
    expect(server.calls).toEqual(["open", "start", "stop", "close", "start"]);
    expect(host.status()).toMatchObject({ state: "on", inviteOrigin: "https://192.168.0.10:4600", wan: null });
  });

  it("em LAN o roteador não é tocado", async () => {
    const { host, server, portMapper } = setup();
    await host.configure(LAN);
    await host.turnOn();
    await host.configure({ ...LAN, lanAddress: "25.1.2.3" });
    await host.turnOff();
    expect(server.calls).toEqual(["start", "stop", "start", "stop"]);
    expect(portMapper.ports).toEqual([]);
  });

  it("sem rede nenhuma: o convite em 127.0.0.1 não é chamado de endereço da rede local", async () => {
    const { host, portMapper } = setup({ addresses: [] });
    portMapper.result = { ok: false, reason: "no-gateway" };
    await host.configure({ ...WAN, lanAddress: null });
    expect((await host.turnOn()).ok).toBe(true);
    expect(host.status()).toMatchObject({
      state: "on",
      inviteOrigin: "https://127.0.0.1:4600",
      error: "Este computador não está em nenhuma rede. Só ele alcança o escritório.",
    });
  });

  it("o roteador informa algo que não é IPv4: não vira aviso de CGNAT nem vai no convite", async () => {
    const { host, server, portMapper } = setup();
    portMapper.result = { ok: true, via: "upnp", externalIp: "<b>203.0.113.7</b>" };
    await host.configure(WAN);
    await host.turnOn();
    expect(server.launches[0]!.publicUrl).toBe("https://192.168.0.10:4600");
    expect(host.status()).toMatchObject({ wan: { mapping: "mapped", via: "upnp", externalIp: null, notPublic: false } });
  });

  it.each(["port-in-use", "timeout"] as const)("o servidor não sobe (%s): a porta no roteador é desfeita", async (error) => {
    const { host, server } = setup();
    await host.configure(WAN);
    server.results.push({ ok: false, error });
    expect((await host.turnOn()).ok).toBe(false);
    expect(server.calls).toEqual(["open", "start", "close"]);
    expect(host.status()).toMatchObject({ state: "off", wan: null });
  });

  it("o loopback não confere: para o servidor, desfaz a porta no roteador e fica a porta em uso", async () => {
    const { host, server } = setup({ local: false });
    await host.configure(WAN);
    const error = PORT_BUSY;
    expect(await host.turnOn()).toEqual({ ok: false, error });
    expect(server.calls).toEqual(["open", "start", "stop", "close"]);
    expect(host.status()).toMatchObject({ state: "off", error, inviteOrigin: null, wan: null });
  });

  it("o servidor saiu sozinho: a porta no roteador é desfeita", async () => {
    const { host, server } = setup();
    await host.configure(WAN);
    await host.turnOn();
    server.crash();
    await vi.waitFor(() => expect(server.calls).toEqual(["open", "start", "close"]));
    expect(host.status()).toMatchObject({ state: "off", wan: null });
  });
});

describe("apagar o escritório (#164)", () => {
  const NOT_CREATED = "Crie o escritório primeiro.";
  const REMOVE_FAILED = "Não consegui apagar o escritório por completo. Feche outros programas que usem a pasta do WorkForces e tente de novo.";
  const office = () => join(dir, "office");
  /** O banco e o certificado, que o servidor de mentira não cria. */
  const fillOffice = () => {
    mkdirSync(join(office(), "tls"), { recursive: true });
    writeFileSync(join(office(), "workforces.db"), "banco");
    writeFileSync(join(office(), "tls", "ca.pem"), "PEM");
  };

  it("no ar: para o servidor, desfaz a porta no roteador, esquece as contas, apaga a pasta e, por último, o host.json", async () => {
    const { host, server, accounts } = setup();
    await host.configure(WAN);
    await host.turnOn();
    fillOffice();
    expect(await host.remove()).toEqual({ ok: true });
    expect(server.calls).toEqual(["open", "start", "stop", "close", "forget", "removeDir"]);
    expect(accounts.forgotten).toEqual([PIN]);
    expect([existsSync(office()), existsSync(file)]).toEqual([false, false]);
    expect(host.status()).toMatchObject({ created: false, state: "off", settings: null, error: null, addressChanged: null, inviteOrigin: null, wan: null });
    expect(host.hostedPin()).toBeNull();
  });

  it("criado e nunca ligado, sem pasta: apaga, e não há contas para esquecer", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    expect(await host.remove()).toEqual({ ok: true });
    expect(server.calls).toEqual(["removeDir"]);
    expect(existsSync(file)).toBe(false);
  });

  it("sem escritório: recusa sem mexer no disco", async () => {
    const { host, server } = setup();
    fillOffice();
    expect(await host.remove()).toEqual({ ok: false, error: NOT_CREATED });
    expect(server.calls).toEqual([]);
    expect(existsSync(join(office(), "workforces.db"))).toBe(true);
  });

  it("outro programa segura a pasta: diz o que fazer, o escritório continua na lista, e tentar de novo termina", async () => {
    const { host, disk, accounts } = setup();
    await host.configure(LAN);
    await host.turnOn();
    fillOffice();
    disk.locked = true;
    expect(await host.remove()).toEqual({ ok: false, error: REMOVE_FAILED });
    expect(host.status()).toMatchObject({ created: true, state: "off", error: REMOVE_FAILED });
    expect(existsSync(file)).toBe(true);
    // As contas já saíram: se a pessoa ligar de novo com um certificado novo, as do antigo não ficam perdidas na lista.
    expect(accounts.forgotten).toEqual([PIN]);
    disk.locked = false;
    expect(await host.remove()).toEqual({ ok: true });
    expect(host.status()).toMatchObject({ created: false, error: null });
  });

  it("a lista de escritórios não grava: nada é apagado, e tentar de novo termina (senão o escritório apagado voltaria no próximo início)", async () => {
    const { host, server, accounts } = setup();
    await host.configure(LAN);
    await host.turnOn();
    fillOffice();
    accounts.locked = true;
    expect(await host.remove()).toEqual({ ok: false, error: REMOVE_FAILED });
    expect(server.calls).toEqual(["start", "stop", "forget"]);
    expect([existsSync(join(office(), "workforces.db")), existsSync(file)]).toEqual([true, true]);
    expect(host.hostedPin()).toBe(PIN);
    accounts.locked = false;
    expect(await host.remove()).toEqual({ ok: true });
    expect([existsSync(office()), existsSync(file)]).toEqual([false, false]);
  });

  it("pedido com o escritório ligando: espera subir, para e apaga", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    const release = server.hold();
    const on = host.turnOn();
    const removed = host.remove();
    release();
    expect(await on).toMatchObject({ ok: true });
    expect(await removed).toEqual({ ok: true });
    expect(server.calls).toEqual(["start", "stop", "forget", "removeDir"]);
    expect(host.status()).toMatchObject({ created: false, state: "off" });
  });

  it("um ligar pedido logo depois não sobe um escritório que não existe mais", async () => {
    const { host, server } = setup();
    await host.configure(LAN);
    const removed = host.remove();
    const on = host.turnOn();
    expect(await removed).toMatchObject({ ok: true });
    expect(await on).toEqual({ ok: false, error: NOT_CREATED });
    expect(server.calls).toEqual(["removeDir"]);
  });

  it("criar outro depois começa do zero: sem a conta do anfitrião nem o pino do antigo", async () => {
    const { host } = setup();
    await host.configure({ ...LAN, officePassword: "abc123" });
    await host.turnOn();
    host.setHostAccount("ana");
    await host.remove();
    expect(await host.configure({ ...LAN, name: "Outro" })).toMatchObject({ ok: true });
    expect(saved()).toMatchObject({ name: "Outro", hostAccount: null, pin: null, officePassword: null, lastInviteHost: null });
  });
});
