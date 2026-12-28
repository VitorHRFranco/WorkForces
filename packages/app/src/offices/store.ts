import { randomUUID } from "node:crypto";
import { copyFileSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../atomic-write.js";
import { OfficeName, PIN_PATTERN } from "@workforces/protocol";
import { parseOfficeAddress } from "../links.js";
import { MAX_ANCHOR_LENGTH } from "../net/pinned.js";
import { tr } from "../i18n.js";

/** Onde as sessões ficam cifradas (no Electron, o `safeStorage`; no Windows, o DPAPI). */
export interface SecretBox {
  /** false: o sistema não tem onde guardar segredos; as sessões ficam só na memória. */
  available(): boolean;
  /** Cifra e devolve em base64. */
  seal(plain: string): string;
  /** Decifra; lança se não conseguir. */
  open(sealed: string): string;
}

export interface StoredOffice {
  id: string;
  url: string;
  userName: string | null;
  session: string | null;
  /** O token da ponte (agentes) deste escritório, cifrado como a sessão. */
  bridgeToken: string | null;
  /** O pino do certificado do convite e a âncora conferida por ele; os dois nulos (CA pública) ou os dois preenchidos. */
  pin: string | null;
  anchor: string | null;
  /** O nome que o escritório informou no `/api/health` da última vez que respondeu. */
  name: string | null;
  /** Os endereços de antes de um "Trocar endereço" (os mais recentes primeiro): os agentes abertos neles continuam sendo deste escritório (#17). */
  formerUrls?: string[];
}

/** Quantos endereços antigos ficam guardados por escritório. */
const MAX_FORMER_URLS = 5;

/** Avisos da tela inicial quando o perfil não pôde ser lido. */
const PROFILE_LOCKED = (): string => tr("app.store.locked");
const profileReset = (copied: string | null): string =>
  copied === null
    ? tr("app.store.unreadable")
    : tr("app.store.unreadableCopied", { file: copied });

/** O `offices.json`: a `session` vai cifrada pelo `SecretBox`. */
const OfficesFile = z.object({
  version: z.literal(1),
  lastUsed: z.string().nullable(),
  offices: z.array(z.object({ id: z.string(), url: z.string().refine((u) => { const r = parseOfficeAddress(u); return "url" in r && r.url === u; }, "endereço de escritório inválido"), userName: z.string().nullable(), session: z.string().nullable(), bridgeToken: z.string().nullable().default(null), pin: z.string().regex(PIN_PATTERN).nullable().default(null), anchor: z.string().max(MAX_ANCHOR_LENGTH).nullable().default(null), name: OfficeName.nullable().catch(null).default(null), formerUrls: z.array(z.string().max(2048)).max(MAX_FORMER_URLS).optional().catch(undefined) }).refine((o) => (o.pin === null) === (o.anchor === null), "pin e âncora andam juntos")),
});

/** Os escritórios do perfil local: quem o app já abriu e a sessão de cada um. */
export class OfficeStore {
  private offices: StoredOffice[];
  private last: string | null;
  /** O que foi gravado por último (com as sessões em claro), para não regravar sem mudança. */
  private written: string;
  /** O aviso para a tela inicial quando o perfil não pôde ser lido, ou null. */
  readonly problem: string | null;
  /** O arquivo existe mas não pôde ser lido: nesta execução nada é gravado por cima dele. */
  private readonly readOnly: boolean;

  private constructor(
    private readonly file: string,
    private readonly box: SecretBox,
    offices: StoredOffice[],
    last: string | null,
    problem: string | null = null,
    readOnly = false,
  ) {
    this.offices = offices;
    this.last = last;
    this.problem = problem;
    this.readOnly = readOnly;
    this.written = this.snapshot();
  }

  static load(file: string, box: SecretBox, log: (message: string) => void = () => {}): OfficeStore {
    let raw: string;
    try {
      raw = readFileSync(file, "utf8");
    } catch (err) {
      // Só "não existe" é perfil novo. Outro erro (antivírus ou backup segurando o arquivo) não pode virar um perfil
      // vazio que a próxima gravação use para sobrescrever o arquivo de verdade: a lista vale só na memória até fechar.
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return new OfficeStore(file, box, [], null);
      OfficeStore.keepBadCopy(file, `não consegui ler o ${basename(file)} (${err instanceof Error ? err.message : String(err)})`, log, "a lista fica só na memória até fechar o app");
      return new OfficeStore(file, box, [], null, PROFILE_LOCKED(), true);
    }
    try {
      const data = OfficesFile.parse(JSON.parse(raw));
      const offices = data.offices.map((entry) => ({ ...entry, session: OfficeStore.unseal(entry.session, box), bridgeToken: OfficeStore.unseal(entry.bridgeToken, box) }));
      const last = offices.some((entry) => entry.id === data.lastUsed) ? data.lastUsed : null;
      return new OfficeStore(file, box, offices, last);
    } catch (err) {
      const copied = OfficeStore.keepBadCopy(file, `${basename(file)} ilegível (${err instanceof Error ? err.message : String(err)})`, log, "recomeçando vazio");
      return new OfficeStore(file, box, [], null, profileReset(copied));
    }
  }

  /** Guarda `<arquivo>.bad` e registra o motivo; devolve o nome da cópia, ou null se ela não foi feita. */
  private static keepBadCopy(file: string, reason: string, log: (message: string) => void, outcome: string): string | null {
    const copy = `${file}.bad`;
    try {
      copyFileSync(file, copy);
    } catch {
      log(`${reason}; ${outcome}`);
      return null;
    }
    log(`${reason}; copiado para ${copy} e ${outcome}`);
    return basename(copy);
  }

  /** Sessão que não decifra (outro usuário do sistema, cofre trocado): vira null, e a pessoa entra de novo. */
  private static unseal(session: string | null, box: SecretBox): string | null {
    if (session === null) return null;
    try {
      return box.open(session);
    } catch {
      return null;
    }
  }

  list(): StoredOffice[] {
    return this.offices.map((entry) => ({ ...entry }));
  }

  get(id: string): StoredOffice | null {
    const found = this.offices.find((entry) => entry.id === id);
    return found ? { ...found } : null;
  }

  lastUsed(): StoredOffice | null {
    return this.last === null ? null : this.get(this.last);
  }

  /**
   * Mesmo endereço, mesmo nome e o mesmo pino (ou a entrada sem pino que ganha um) atualizam a entrada; senão, cria
   * outra. Vira o último usado.
   */
  saveLogin(url: string, userName: string, session: string, tls: { pin: string | null; anchor: string | null }): StoredOffice {
    // Com pino, o mesmo IP de rede local se repete entre escritórios: o pino é que diz se é o mesmo. Juntar dois
    // levaria a sessão e o token da ponte de um para o outro.
    const same = this.offices.filter((e) => e.url === url && e.userName === userName);
    // Só o mesmo pino é a mesma entrada. Uma entrada sem pino (certificado comum) que agora aparece com um certificado
    // próprio é outro escritório (ou alguém no meio da rede): nunca herda a sessão nem o token da ponte dela (#42).
    let entry = same.find((e) => e.pin === tls.pin);
    if (entry) {
      entry.session = session;
    } else {
      entry = { id: randomUUID(), url, userName, session, bridgeToken: null, pin: tls.pin, anchor: tls.anchor, name: null };
      this.offices.push(entry);
    }
    this.last = entry.id;
    this.persist();
    return { ...entry };
  }

  /** A conta deste escritório trocou de nome (#49): a entrada passa a lembrar o nome novo. */
  rename(id: string, userName: string): void {
    const entry = this.offices.find((e) => e.id === id);
    if (!entry || entry.userName === userName) return;
    entry.userName = userName;
    this.persist();
  }

  setSession(id: string, session: string | null): void {
    const entry = this.offices.find((e) => e.id === id);
    if (!entry) return;
    entry.session = session;
    this.persist();
  }

  setBridgeToken(id: string, token: string | null): void {
    const entry = this.offices.find((e) => e.id === id);
    if (!entry) return;
    entry.bridgeToken = token;
    this.persist();
  }

  /** O nome que o escritório informou; o mesmo nome não regrava o arquivo. */
  setName(id: string, name: string | null): void {
    const entry = this.offices.find((e) => e.id === id);
    if (!entry || entry.name === name) return;
    entry.name = name;
    this.persist();
  }

  /** O endereço de um escritório salvo mudou (DHCP, outro IP): conta, token, pino e âncora ficam. */
  setUrl(id: string, url: string): "ok" | "duplicate" | "missing" {
    const entry = this.offices.find((e) => e.id === id);
    if (!entry) return "missing";
    // Outro pino no mesmo endereço é outro escritório (como no `saveLogin`): só a mesma conta no mesmo escritório duplica.
    if (this.offices.some((e) => e.id !== id && e.url === url && e.userName === entry.userName && e.pin === entry.pin)) return "duplicate";
    if (entry.url !== url) entry.formerUrls = [entry.url, ...(entry.formerUrls ?? []).filter((former) => former !== url && former !== entry.url)].slice(0, MAX_FORMER_URLS);
    entry.url = url;
    this.persist();
    return "ok";
  }

  markUsed(id: string): void {
    if (!this.offices.some((e) => e.id === id)) return;
    this.last = id;
    this.persist();
  }

  forget(id: string): void {
    this.offices = this.offices.filter((e) => e.id !== id);
    if (this.last === id) this.last = null;
    this.persist();
  }

  /** Esquece todas as contas do escritório com este pino (#164), numa gravação só. */
  forgetPin(pin: string): void {
    this.offices = this.offices.filter((e) => e.pin !== pin);
    if (this.last !== null && !this.offices.some((e) => e.id === this.last)) this.last = null;
    this.persist();
  }

  private snapshot(): string {
    return JSON.stringify({ lastUsed: this.last, offices: this.offices });
  }

  /** Grava `<arquivo>.tmp` e renomeia, para um corte no meio não deixar o arquivo pela metade. */
  private persist(): void {
    if (this.readOnly) return;
    const snapshot = this.snapshot();
    if (snapshot === this.written) return;
    const canSeal = this.box.available();
    const data = {
      version: 1,
      lastUsed: this.last,
      // Sem cofre, a sessão e o token da ponte não vão para o disco: fica só na memória.
      offices: this.offices.map((e) => ({ ...e, session: canSeal && e.session !== null ? this.box.seal(e.session) : null, bridgeToken: canSeal && e.bridgeToken !== null ? this.box.seal(e.bridgeToken) : null })),
    };
    // Só o dono lê (#22): sem chaveiro no Linux, a sessão vai cifrada só com a chave fixa do Chromium.
    writeFileAtomic(this.file, JSON.stringify(data), 0o600);
    this.written = snapshot;
  }
}
