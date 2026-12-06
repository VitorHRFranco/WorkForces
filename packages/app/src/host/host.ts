import { isIPv4 } from "node:net";
import { OfficeName, type HostAddressInfo, type HostConfigResult, type HostSettingsInput, type HostState, type HostStatus, type WanStatus } from "@workforces/protocol";
import { suggestAddress } from "./addresses.js";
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
const portInUse = (port: number): string => tr("app.host.portInUse", { port });
const LOOPBACK = "127.0.0.1";

export type HostTurnOn = { ok: true; pin: string; anchor: string } | { ok: false; error: string };

export interface HostDeps {
  settings: HostSettingsStore;
  server: Pick<EmbeddedServer, "start" | "stop" | "onExit">;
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
  /** O mapa do escritório; null no desenvolvimento (o servidor acha o do repositório). */
  mapFile: string | null;
  /** Onde o escritório guarda o banco e o certificado. */
  dataDir: string;
  emit(status: HostStatus): void;
  log(m: string): void;
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** O host que vai no convite; `loopback` é o próprio computador (sem rede). */
type InviteHost = { host: string; loopback: boolean };

/** O que vem do roteador não é confiável: só um IPv4 vale como IP público (nem aviso, nem convite com o resto). */
const onlyIPv4 = (mapped: MapResult): MapResult => (mapped.ok && mapped.externalIp !== null && !isIPv4(mapped.externalIp) ? { ok: true, externalIp: null } : mapped);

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
  /** O `portMapper` foi chamado para abrir e ainda não foi fechado. */
  private portOpen = false;
  /** O que o servidor no ar respondeu no ready. */
  private live: { pin: string; anchor: string } | null = null;
  /** Ligar, desligar e reiniciar rodam um de cada vez, na ordem dos pedidos. */
  private queue: Promise<unknown> = Promise.resolve();
  private turningOn: Promise<HostTurnOn> | null = null;
  private turningOff: Promise<void> | null = null;

  constructor(private readonly deps: HostDeps) {
    deps.server.onExit(() => {
      this.clearLive();
      this.change("off", STOPPED_ALONE());
      // Sem servidor, a porta no roteador não leva a nada: desfaz na vez dela, antes de um novo ligar.
      void this.serial(() => this.closeMapping());
    });
  }

  status(): HostStatus {
    const saved = this.deps.settings.get();
    return {
      created: saved !== null,
      state: this.state,
      settings: saved ? { name: saved.name, mode: saved.mode, port: saved.port, lanAddress: saved.lanAddress, hasOfficePassword: saved.officePassword !== null } : null,
      inviteOrigin: this.inviteOrigin,
      addresses: this.deps.addresses(),
      addressChanged: this.addressChanged,
      wan: this.wan,
      error: this.error,
      portBusy: this.portBusy,
    };
  }

  /**
   * Grava as escolhas; com o escritório no ar, trocar o nome, o modo ou o endereço o reinicia. Ao criar, a porta é a primeira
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
      (previous.name !== name.data || previous.mode !== input.mode || previous.lanAddress !== lanAddress || previous.officePassword !== officePassword);
    if (changed) {
      await this.serial(async () => {
        if (this.state !== "on") return;
        await this.stopNow();
        await this.startNow();
      });
    }
    return { ok: true, status: this.status() };
  }

  /** Liga o escritório; já ligado (ou ligando), devolve o mesmo resultado sem subir outro servidor. */
  turnOn(): Promise<HostTurnOn> {
    if (this.turningOn) return this.turningOn;
    const pending: Promise<HostTurnOn> = this.serial(() => this.startNow()).finally(() => {
      if (this.turningOn === pending) this.turningOn = null;
    });
    this.turningOn = pending;
    return pending;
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
   * A primeira conta com que o anfitrião entra no próprio escritório vira o admin (WF_ADMINS) a partir do próximo ligar
   * (#42). Depois não muda sozinha (#46): uma conta de teste entrando por este computador não vira admin.
   */
  setHostAccount(name: string): void {
    const saved = this.deps.settings.get();
    if (!saved || saved.hostAccount !== null) return;
    try {
      this.deps.settings.save({ ...saved, hostAccount: name });
    } catch (error) {
      this.deps.log(`não consegui gravar a conta do anfitrião no host.json (${errorText(error)})`);
    }
  }

  turnOff(): Promise<void> {
    if (this.turningOff) return this.turningOff;
    const pending: Promise<void> = this.serial(() => this.stopNow()).finally(() => {
      if (this.turningOff === pending) this.turningOff = null;
    });
    this.turningOff = pending;
    return pending;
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
    const chosen = list.find((info) => info.address === settings.lanAddress) ?? suggestAddress(list);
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
      externalIp,
      notPublic: externalIp !== null && classifyIp(externalIp) !== "public",
    };
  }

  private async startNow(): Promise<HostTurnOn> {
    if (this.state === "on" && this.live) return { ok: true, ...this.live };
    const settings = this.deps.settings.get();
    if (!settings) return { ok: false, error: NOT_CREATED() };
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
      const started = await this.deps.server.start({ node, entry: this.deps.entry, host: "0.0.0.0", port: settings.port, publicUrl, dataDir: this.deps.dataDir, mapFile: this.deps.mapFile, officeName: settings.name, officePassword: settings.officePassword, admins: settings.hostAccount });
      if (!started.ok) {
        if (started.error === "port-in-use") return await this.failed(portInUse(settings.port), true);
        return await this.failed(started.error === "timeout" ? START_TIMEOUT() : START_FAILED());
      }
      const { pin, anchor } = started;
      // No Windows, o bind em 0.0.0.0 dá certo mesmo com outro programa só em 127.0.0.1 na porta, e o anfitrião cairia
      // nele: quem responde no loopback precisa ter o pino deste servidor.
      const local = await this.deps.confirmLocal(`https://${LOOPBACK}:${settings.port}`, pin).catch(() => false);
      if (!local) {
        await this.deps.server.stop();
        return await this.failed(portInUse(settings.port), true);
      }
      const before = settings.lastInviteHost;
      // Sem rede, o 127.0.0.1 não é o endereço de ninguém: o último endereço de verdade continua valendo para comparar.
      const lastInviteHost = invite.loopback ? before : invite.host;
      // Grava só depois do ready: o pino existe quando o certificado existe, e o endereço vale porque o servidor subiu com ele.
      try {
        this.deps.settings.save({ ...(this.deps.settings.get() ?? settings), pin, lastInviteHost });
      } catch (error) {
        this.deps.log(`não consegui gravar o pino no host.json (${errorText(error)})`);
      }
      this.addressChanged = !invite.loopback && before !== null && before !== invite.host ? { from: before, to: invite.host } : null;
      this.live = { pin, anchor };
      this.inviteOrigin = publicUrl;
      this.wan = mapped ? this.wanStatus(mapped) : null;
      this.change("on", invite.loopback ? NO_NETWORK() : null);
      return { ok: true, pin, anchor };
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
