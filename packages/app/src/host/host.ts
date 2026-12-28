import { isIPv4 } from "node:net";
import { OfficeName, floorToLay, sameDesign, suggestedAddress, type HostAddressInfo, type HostConfigResult, type HostSettingsInput, type HostState, type HostStatus, type OfficeDesign, type WanStatus } from "@workforces/protocol";
import type { EmbeddedServer } from "./server-process.js";
import type { HostSettings, HostSettingsStore } from "./settings.js";
import { pickFreePort } from "./ports.js";
import { classifyIp, type MapResult, type PortMapper } from "./wan.js";
import { tr } from "../i18n.js";

const BAD_NAME = (): string => tr("app.host.badName");
const noFreePort = (port: number): string => tr("app.host.noFreePort", { port });
const NOT_CREATED = (): string => tr("app.host.notCreated");
const UNKNOWN_ADDRESS = (): string => tr("app.host.unknownAddress");
const NO_NODE = (): string => tr("app.host.noNode");
const NO_NETWORK = (): string => tr("app.host.noNetwork");
const STOPPED_ALONE = (): string => tr("app.host.stoppedAlone");
const START_FAILED = (): string => tr("app.host.startFailed");
const START_TIMEOUT = (): string => tr("app.host.startTimeout");
const SAVE_FAILED = (): string => tr("app.host.saveFailed");
const REMOVE_FAILED = (): string => tr("app.host.removeFailed");
const portInUse = (port: number): string => tr("app.host.portInUse", { port });
const LOOPBACK = "127.0.0.1";

/** `notice`: ligou, mas a pessoa precisa ler algo antes de entrar (a planta escolhida não serviu, #126). */
export type HostTurnOn = { ok: true; pin: string; anchor: string; notice?: string } | { ok: false; error: string };

export interface HostDeps {
  settings: HostSettingsStore;
  server: Pick<EmbeddedServer, "start" | "stop" | "setOwner" | "onExit">;
  /** Na WAN, abre a porta no roteador (UPnP) antes de o servidor subir. */
  portMapper: PortMapper;
  findNode(): Promise<string | null>;
  /** Dá para ouvir nesta porta agora (ao criar e no "Usar outra porta"). */
  isPortFree(port: number): Promise<boolean>;
  /** A primeira porta que o app tenta ao criar: 4600, ou `WF_HOST_FIRST_PORT` nos testes. */
  firstPort: number;
  addresses(): HostAddressInfo[];
  /** true quando quem responde em `url` tem o certificado deste `pin` (é o servidor que acabou de subir). */
  confirmLocal(url: string, pin: string): Promise<boolean>;
  /** O `embedded.js` do servidor. */
  entry: string;
  /** O arquivo do mapa desta planta e deste visual (#126). */
  mapFile(design: OfficeDesign): string;
  /** Onde o escritório guarda o banco e o certificado. */
  dataDir: string;
  /** Tira da lista de escritórios as contas salvas do escritório com este pino; lança se não conseguir gravar. */
  forgetAccounts(pin: string): void;
  /** Apaga uma pasta inteira; não reclama se ela não existe. */
  removeDir(dir: string): Promise<void>;
  emit(status: HostStatus): void;
  log(m: string): void;
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** O host que vai no convite; `loopback` é o próprio computador (sem rede). */
type InviteHost = { host: string; loopback: boolean };

/** O que vem do roteador não é confiável: só um IPv4 vale como IP público (nem aviso, nem convite com o resto). */
const onlyIPv4 = (mapped: MapResult): MapResult => (mapped.ok && mapped.externalIp !== null && !isIPv4(mapped.externalIp) ? { ...mapped, externalIp: null } : mapped);

/** O escritório deste computador: as escolhas, o servidor embutido e o estado que a tela mostra. */
export class Host {
  private state: HostState = "off";
  private error: string | null = null;
  private inviteOrigin: string | null = null;
  private addressChanged: { from: string; to: string } | null = null;
  /** Na WAN ligada: o que o roteador respondeu e se os convites caíram na LAN. */
  private wan: WanStatus | null = null;
  /** O último ligar falhou por porta em uso. */
  private portBusy = false;
  /** Por que a planta escolhida foi desfeita ao ligar (#126), até o próximo ligar. */
  private planRefused: string | null = null;
  /** O pedido de administrador do Firewall está na tela (#50). */
  private askingFirewall = false;
  /** O `portMapper` foi chamado para abrir e ainda não foi fechado. */
  private portOpen = false;
  /** O que o servidor no ar respondeu no ready. */
  private live: { pin: string; anchor: string } | null = null;
  /** Ligar, desligar e reiniciar rodam um de cada vez, na ordem dos pedidos. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Quantos trabalhos já entraram na fila: um ligar (ou desligar) em andamento só é reaproveitado se nada entrou depois dele. */
  private queued = 0;
  private turningOn: { promise: Promise<HostTurnOn>; at: number } | null = null;
  private turningOff: { promise: Promise<void>; at: number } | null = null;

  constructor(private readonly deps: HostDeps) {
    deps.server.onExit(() => {
      this.clearLive();
      this.change("off", STOPPED_ALONE());
      // Sem servidor, a porta no roteador não leva a nada: desfaz na vez dela, antes de um novo ligar.
      void this.serial(() => this.closeMapping());
    });
  }

  setAskingFirewall(asking: boolean): void {
    if (this.askingFirewall === asking) return;
    this.askingFirewall = asking;
    this.deps.emit(this.status());
  }

  status(): HostStatus {
    const saved = this.deps.settings.get();
    return {
      created: saved !== null,
      state: this.state,
      settings: saved ? { name: saved.name, mode: saved.mode, port: saved.port, lanAddress: saved.lanAddress, hasOfficePassword: saved.officePassword !== null, design: saved.design } : null,
      inviteOrigin: this.inviteOrigin,
      addresses: this.deps.addresses(),
      addressChanged: this.addressChanged,
      wan: this.wan,
      error: this.error,
      portBusy: this.portBusy,
      askingFirewall: this.askingFirewall,
    };
  }

  /**
   * Grava as escolhas; com o escritório no ar, trocar o nome, o modo, o endereço ou a planta o reinicia. Ao criar, a porta é a primeira
   * livre a partir de `firstPort`; depois ela só muda pelo "Usar outra porta" (mudar sozinha quebraria quem já entrou).
   */
  async configure(input: HostSettingsInput): Promise<HostConfigResult> {
    const name = OfficeName.safeParse(input.name);
    if (!name.success) return { ok: false, error: BAD_NAME() };
    if (input.lanAddress !== null && !this.deps.addresses().some((info) => info.address === input.lanAddress)) return { ok: false, error: UNKNOWN_ADDRESS() };
    const previous = this.deps.settings.get();
    const port = previous?.port ?? (await pickFreePort(this.deps.firstPort, this.deps.isPortFree));
    if (port === null) return { ok: false, error: noFreePort(this.deps.firstPort) };
    // null mantém a senha atual; "" (ou só espaços) tira; outro texto troca, sem os espaços das pontas (quem entra digita
    // sem eles, e a tela de entrar também os tira).
    const officePassword = input.officePassword === null ? (previous?.officePassword ?? null) : input.officePassword.trim() === "" ? null : input.officePassword.trim();
    // Na WAN a tela não mostra o seletor de rede e manda null: a rede escolhida antes (o Hamachi, por exemplo) fica guardada
    // para quando voltar à LAN, e serve de reserva quando o roteador não dá o IP público (#17).
    const lanAddress = input.mode === "wan" && input.lanAddress === null ? (previous?.lanAddress ?? null) : input.lanAddress;
    // A última planta que subiu fica guardada até a nova subir: se não couber todo mundo, o escritório volta a ela (#126).
    const opened = previous?.designBefore ?? previous?.design ?? null;
    const designBefore = opened === null || sameDesign(opened, input.design) ? null : opened;
    try {
      this.deps.settings.save({
        name: name.data,
        mode: input.mode,
        port,
        lanAddress,
        officePassword,
        hostAccount: previous?.hostAccount ?? null,
        pin: previous?.pin ?? null,
        lastInviteHost: previous?.lastInviteHost ?? null,
        design: input.design,
        designBefore,
      });
    } catch (error) {
      this.deps.log(`não consegui gravar o host.json (${errorText(error)})`);
      return { ok: false, error: SAVE_FAILED() };
    }
    // Desligado, o erro da última tentativa (ex.: porta ocupada) já foi respondido com a escolha nova.
    if (this.state === "off") {
      this.error = null;
      this.portBusy = false;
    }
    this.deps.emit(this.status());
    const changed =
      previous !== null &&
      (previous.name !== name.data || previous.mode !== input.mode || previous.lanAddress !== lanAddress || previous.officePassword !== officePassword || !sameDesign(previous.design, input.design));
    let refused: string | null = null;
    if (changed) {
      await this.serial(async () => {
        if (this.state !== "on") return;
        await this.stopNow();
        await this.startNow();
        refused = this.planRefused;
      });
    }
    return refused === null ? { ok: true, status: this.status() } : { ok: false, error: refused };
  }

  /**
   * Liga o escritório; já ligado (ou ligando), devolve o mesmo resultado sem subir outro servidor. Um ligar com outro trabalho
   * na fila depois dele (ligar → desligar → ligar) não é reaproveitado: o pedido novo entra na fila (#17).
   */
  turnOn(): Promise<HostTurnOn> {
    if (this.turningOn && this.turningOn.at === this.queued) return this.turningOn.promise;
    const entry = { promise: null as unknown as Promise<HostTurnOn>, at: 0 };
    entry.promise = this.serial(() => this.startNow()).finally(() => {
      if (this.turningOn === entry) this.turningOn = null;
    });
    entry.at = this.queued;
    this.turningOn = entry;
    return entry.promise;
  }

  /** A porta salva está ocupada: escolhe a seguinte livre, grava e liga (desligando antes, se estiver no ar). */
  useAnotherPort(): Promise<HostTurnOn> {
    return this.serial(async () => {
      const saved = this.deps.settings.get();
      if (!saved) return { ok: false, error: NOT_CREATED() };
      const port = await pickFreePort(saved.port + 1, this.deps.isPortFree);
      if (port === null) return { ok: false, error: noFreePort(saved.port + 1) };
      await this.stopNow();
      try {
        this.deps.settings.save({ ...saved, port });
      } catch (error) {
        this.deps.log(`não consegui gravar o host.json (${errorText(error)})`);
        return { ok: false, error: SAVE_FAILED() };
      }
      return this.startNow();
    });
  }

  /**
   * A primeira conta com que o anfitrião entra no próprio escritório vira o admin dele (WF_ADMINS, #42), já nesta vez: quem
   * acabou de criar o escritório decora sem desligar e ligar (#127). Depois não muda sozinha (#46): uma conta de teste entrando por este computador não vira admin.
   */
  setHostAccount(name: string): void {
    const saved = this.deps.settings.get();
    if (!saved || saved.hostAccount !== null) return;
    try {
      this.deps.settings.save({ ...saved, hostAccount: name });
      this.deps.server.setOwner(name);
    } catch (error) {
      this.deps.log(`não consegui gravar a conta do anfitrião no host.json (${errorText(error)})`);
    }
  }

  /** A conta do anfitrião trocou de nome (#49): continua admin no próximo ligar. Outra conta não mexe. */
  renameHostAccount(from: string, to: string): void {
    const saved = this.deps.settings.get();
    if (!saved || saved.hostAccount !== from) return;
    try {
      this.deps.settings.save({ ...saved, hostAccount: to });
    } catch (error) {
      this.deps.log(`não consegui gravar a conta do anfitrião no host.json (${errorText(error)})`);
    }
  }

  /** Desliga; um desligar já na fila é reaproveitado só se nada entrou depois dele (um ligar no meio pede outro desligar, #17). */
  turnOff(): Promise<void> {
    if (this.turningOff && this.turningOff.at === this.queued) return this.turningOff.promise;
    const entry = { promise: null as unknown as Promise<void>, at: 0 };
    entry.promise = this.serial(() => this.stopNow()).finally(() => {
      if (this.turningOff === entry) this.turningOff = null;
    });
    entry.at = this.queued;
    this.turningOff = entry;
    return entry.promise;
  }

  /**
   * Apaga o escritório deste computador (#164): desliga, esquece as contas salvas dele, tira do disco o banco e o certificado e, por
   * último, o `host.json`. Se algo falhar no meio, ele continua em "Meu escritório", desligado, e apagar de novo termina. As contas
   * vêm antes do disco: é pelo pino que elas são reconhecidas, e sem o `host.json` (ou com um certificado novo) ele se perde.
   */
  remove(): Promise<{ ok: true } | { ok: false; error: string }> {
    return this.serial(async () => {
      if (!this.deps.settings.get()) return { ok: false, error: NOT_CREATED() };
      // Antes de desligar: se o host.json não pôde ser gravado ao ligar, só o servidor no ar sabe o pino.
      const pin = this.hostedPin();
      try {
        await this.stopNow();
        if (pin !== null) this.deps.forgetAccounts(pin);
        await this.deps.removeDir(this.deps.dataDir);
        this.deps.settings.remove();
      } catch (error) {
        this.deps.log(`não consegui apagar o escritório (${errorText(error)})`);
        this.change("off", REMOVE_FAILED());
        return { ok: false, error: REMOVE_FAILED() };
      }
      this.addressChanged = null;
      this.planRefused = null;
      this.change("off", null);
      return { ok: true };
    });
  }

  /** A senha do escritório deste computador (null: sem senha ou sem escritório); o app a manda sozinho ao entrar nele. */
  officePassword(): string | null {
    return this.deps.settings.get()?.officePassword ?? null;
  }

  /** O pino do certificado do escritório deste computador: é por ele que a entrada salva é reconhecida. */
  hostedPin(): string | null {
    return this.live?.pin ?? this.deps.settings.get()?.pin ?? null;
  }

  /** O endereço pelo qual este computador entra no próprio escritório (o servidor escuta em todas as redes). */
  localUrl(): string | null {
    const saved = this.deps.settings.get();
    return saved ? `https://${LOOPBACK}:${saved.port}` : null;
  }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    this.queued++;
    const run = this.queue.then(job);
    this.queue = run.catch(() => {});
    return run;
  }

  private change(state: HostState, error: string | null, portBusy = false): void {
    this.state = state;
    this.error = error;
    this.portBusy = portBusy;
    this.deps.emit(this.status());
  }

  /** O que só vale com o servidor no ar. */
  private clearLive(): void {
    this.live = null;
    this.inviteOrigin = null;
    this.wan = null;
  }

  private async failed(error: string, portBusy = false): Promise<HostTurnOn> {
    this.deps.log(`não consegui ligar o escritório: ${error}`);
    // Sem servidor, a porta aberta no roteador não leva a nada.
    await this.closeMapping();
    this.clearLive();
    this.change("off", error, portBusy);
    return { ok: false, error };
  }

  /** Desfaz a porta no roteador, se este escritório pediu uma; nunca falha (o roteador pode nem responder). */
  private async closeMapping(): Promise<void> {
    if (!this.portOpen) return;
    this.portOpen = false;
    try {
      await this.deps.portMapper.close();
    } catch (error) {
      this.deps.log(`não consegui desfazer a porta no roteador (${errorText(error)})`);
    }
  }

  /** O endereço da rede local: o escolhido ou, se ele sumiu, a sugestão; sem rede nenhuma, o próprio computador. */
  private lanHost(settings: HostSettings): InviteHost {
    const list = this.deps.addresses();
    const chosen = list.find((info) => info.address === settings.lanAddress) ?? suggestedAddress(list);
    return chosen ? { host: chosen.address, loopback: false } : { host: LOOPBACK, loopback: true };
  }

  /** O endereço do convite. Na WAN: o IP público do roteador e, sem ele, o da rede local (sem consultar nada de fora). */
  private inviteHost(settings: HostSettings, mapped: MapResult | null): InviteHost {
    if (settings.mode === "lan") return this.lanHost(settings);
    const externalIp = mapped?.ok ? mapped.externalIp : null;
    if (externalIp !== null && classifyIp(externalIp) === "public") return { host: externalIp, loopback: false };
    return this.lanHost(settings);
  }

  /** O que a tela mostra da WAN: a porta no roteador e o IP que ele informa. */
  private wanStatus(mapped: MapResult): WanStatus {
    const externalIp = mapped.ok ? mapped.externalIp : null;
    return {
      mapping: mapped.ok ? "mapped" : mapped.reason,
      via: mapped.ok ? mapped.via : null,
      externalIp,
      notPublic: externalIp !== null && classifyIp(externalIp) !== "public",
    };
  }

  /**
   * Não cabe todo mundo na planta escolhida (#126): volta à que estava antes e liga nela, com o motivo na tela. Sem uma de antes
   * (o host.json se perdeu, e as contas não), fica desligado.
   */
  private async planTooSmall(tried: OfficeDesign, people: number, desks: number): Promise<HostTurnOn> {
    const text = { plan: tr(`design.plan.${tried.plan}`), people, desks };
    const saved = this.deps.settings.get();
    if (!saved?.designBefore) return this.failed(tr("app.host.planTooSmallNow", text));
    // Escolheu outra enquanto esta subia: a tentativa seguinte já é com ela.
    if (!sameDesign(saved.design, tried)) return this.startNow();
    const before = saved.designBefore;
    try {
      this.deps.settings.save({ ...saved, design: before, designBefore: null });
    } catch (error) {
      this.deps.log(`não consegui gravar o host.json (${errorText(error)})`);
      return this.failed(SAVE_FAILED());
    }
    return this.startNow(tr("app.host.planTooSmall", { ...text, before: tr(`design.plan.${before.plan}`) }));
  }

  /** `planRefused`: o aviso da planta que acabou de ser desfeita. */
  private async startNow(planRefused: string | null = null): Promise<HostTurnOn> {
    if (this.state === "on" && this.live) return { ok: true, ...this.live };
    const settings = this.deps.settings.get();
    if (!settings) return { ok: false, error: NOT_CREATED() };
    this.planRefused = planRefused;
    this.addressChanged = null;
    this.change("starting", null);
    try {
      const node = await this.deps.findNode();
      if (!node) return await this.failed(NO_NODE());
      // Na WAN, a porta abre no roteador antes de o servidor subir: o convite já sai com o IP público.
      let mapped: MapResult | null = null;
      if (settings.mode === "wan") {
        this.portOpen = true;
        mapped = onlyIPv4(await this.deps.portMapper.open(settings.port));
      }
      const invite = this.inviteHost(settings, mapped);
      const publicUrl = `https://${invite.host}:${settings.port}`;
      const started = await this.deps.server.start({ node, entry: this.deps.entry, host: "0.0.0.0", port: settings.port, publicUrl, dataDir: this.deps.dataDir, mapFile: this.deps.mapFile(settings.design), floor: floorToLay(settings.design), officeName: settings.name, officePassword: settings.officePassword, admins: settings.hostAccount });
      if (!started.ok) {
        if (started.error === "plan-too-small") {
          await this.closeMapping();
          return await this.planTooSmall(settings.design, started.people, started.desks);
        }
        if (started.error === "port-in-use") return await this.failed(portInUse(settings.port), true);
        return await this.failed(started.error === "timeout" ? START_TIMEOUT() : START_FAILED());
      }
      const { pin, anchor } = started;
      // No Windows, o bind em 0.0.0.0 dá certo mesmo com outro programa só em 127.0.0.1 na porta, e o anfitrião cairia
      // nele: quem responde no loopback precisa ter o pino deste servidor.
      const local = await this.deps.confirmLocal(`https://${LOOPBACK}:${settings.port}`, pin).catch(() => false);
      // O servidor caiu durante a conferência: o onExit já disse "parou sozinho" e desligou; não volta a "ligado" (#17).
      if (this.state !== "starting") return { ok: false, error: this.error ?? STOPPED_ALONE() };
      if (!local) {
        await this.deps.server.stop();
        return await this.failed(portInUse(settings.port), true);
      }
      const before = settings.lastInviteHost;
      // O endereço com a porta: trocar só a porta ("Usar outra porta") também muda o que os convidados digitam (#17).
      const now = `${invite.host}:${settings.port}`;
      // Sem rede, o 127.0.0.1 não é o endereço de ninguém: o último endereço de verdade continua valendo para comparar.
      const lastInviteHost = invite.loopback ? before : now;
      // Grava só depois do ready: o pino existe quando o certificado existe, e o endereço vale porque o servidor subiu com ele.
      try {
        const saved = this.deps.settings.get() ?? settings;
        // Esta planta subiu: é a ela que uma troca feita enquanto ela subia pode ter de voltar.
        this.deps.settings.save({ ...saved, pin, lastInviteHost, designBefore: sameDesign(saved.design, settings.design) ? null : settings.design });
      } catch (error) {
        this.deps.log(`não consegui gravar o pino no host.json (${errorText(error)})`);
      }
      // Um host.json de antes guarda só o IP: compara só o IP, uma vez, e daí em diante vale o endereço com a porta.
      const changed = before !== null && (before.includes(":") ? before !== now : before !== invite.host);
      this.addressChanged = !invite.loopback && changed ? { from: before, to: before.includes(":") ? now : invite.host } : null;
      this.live = { pin, anchor };
      this.inviteOrigin = publicUrl;
      this.wan = mapped ? this.wanStatus(mapped) : null;
      this.change("on", planRefused ?? (invite.loopback ? NO_NETWORK() : null));
      return { ok: true, pin, anchor, ...(planRefused === null ? {} : { notice: planRefused }) };
    } catch (error) {
      this.deps.log(`não consegui ligar o escritório (${errorText(error)})`);
      return await this.failed(START_FAILED());
    }
  }

  private async stopNow(): Promise<void> {
    if (this.state === "off") return;
    this.change("stopping", null);
    try {
      await this.deps.server.stop();
    } finally {
      // A porta no roteador fecha depois de o servidor parar: a ordem inversa de ligar.
      await this.closeMapping();
      this.clearLive();
      this.change("off", null);
    }
  }
}
