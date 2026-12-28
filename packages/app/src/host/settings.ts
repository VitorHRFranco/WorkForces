import { readFileSync, rmSync } from "node:fs";
import { z } from "zod";
import { OfficeDesign, OfficeName, PIN_PATTERN, TODAY_DESIGN } from "@workforces/protocol";
import { writeFileAtomic } from "../atomic-write.js";

export const DEFAULT_HOST_PORT = 4600;

/** As escolhas da pessoa mais o que o app aprendeu ao subir o escritório. */
export interface HostSettings {
  /** O nome do escritório; null num host.json de antes do nome. */
  name: string | null;
  mode: "lan" | "wan";
  /** Escolhida pelo app ao criar; só muda pelo "Usar outra porta". */
  port: number;
  lanAddress: string | null;
  /** A senha do escritório (#42), em texto como a de um Wi-Fi: vai ao servidor embutido como WF_OFFICE_PASSWORD. */
  officePassword: string | null;
  /** A conta com que o anfitrião entra no próprio escritório: o admin do servidor embutido (WF_ADMINS). */
  hostAccount: string | null;
  /** O pino do certificado do escritório hospedado. */
  pin: string | null;
  /** O endereço usado no último convite (para refazer o link se o endereço mudar). */
  lastInviteHost: string | null;
  /** A planta, o visual e o piso (#126). */
  design: OfficeDesign;
  /** O que valia antes de uma troca que ainda não subiu: se não couber todo mundo, o escritório volta a ele. Null sem troca pendente. */
  designBefore: OfficeDesign | null;
}

// Um host.json de antes do nome não tem `name` e pode ter `wanAddress` (descartado): os dois carregam com o pino.
const HostFile = z.object({
  version: z.literal(1),
  // Um nome salvo antes de a regra apertar não torna o host.json ilegível: fica sem nome, e a pessoa digita outro.
  name: OfficeName.nullable().catch(null).default(null),
  mode: z.enum(["lan", "wan"]),
  port: z.number().int().min(1024).max(65535),
  lanAddress: z.string().min(1).max(64).nullable(),
  officePassword: z.string().max(200).nullable().default(null),
  hostAccount: z.string().max(64).nullable().default(null),
  // Um pino que não tem a forma de um pino (arquivo mexido à mão) vira null: o próximo ligar grava o do certificado (#22).
  pin: z.string().regex(PIN_PATTERN).nullable().catch(null),
  lastInviteHost: z.string().nullable(),
  // De antes das plantas, ou uma que este app não conhece: o escritório de sempre, sem perder o resto.
  design: OfficeDesign.catch(TODAY_DESIGN).default(TODAY_DESIGN),
  designBefore: OfficeDesign.nullable().catch(null).default(null),
});

/** O `host.json`: como este computador hospeda o escritório. */
export class HostSettingsStore {
  private constructor(
    private readonly file: string,
    private current: HostSettings | null,
  ) {}

  static load(file: string, log: (m: string) => void): HostSettingsStore {
    let raw: string;
    try {
      raw = readFileSync(file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") log(`não consegui ler o host.json (${err instanceof Error ? err.message : String(err)})`);
      return new HostSettingsStore(file, null);
    }
    try {
      const { version: _version, ...settings } = HostFile.parse(JSON.parse(raw));
      return new HostSettingsStore(file, settings);
    } catch (err) {
      // O arquivo fica como está: a pessoa pode corrigir à mão; o app só pede as escolhas de novo.
      log(`host.json ilegível, vou pedir as escolhas de novo (${err instanceof Error ? err.message : String(err)})`);
      return new HostSettingsStore(file, null);
    }
  }

  get(): HostSettings | null {
    return this.current ? { ...this.current } : null;
  }

  save(settings: HostSettings): void {
    writeFileAtomic(this.file, JSON.stringify({ version: 1, ...settings }, null, 2));
    this.current = { ...settings };
  }

  /** O escritório foi apagado (#164): sem o arquivo, não há escritório neste computador. */
  remove(): void {
    rmSync(this.file, { force: true });
    this.current = null;
  }
}
