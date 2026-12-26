import { z } from "zod";
import { OfficeDesign } from "./plan.js";

/** O que o servidor embutido (processo filho) conta ao app pelo canal IPC. */
export type EmbeddedToHost =
  | { type: "ready"; pin: string; anchor: string }
  | { type: "failed"; reason: "port-in-use" | "error"; message: string }
  /** A planta tem menos mesas do que pessoas com mesa (#126). */
  | { type: "failed"; reason: "plan-too-small"; people: number; desks: number };

/** O que o app manda ao servidor embutido. */
export type HostToEmbedded =
  | { type: "stop" }
  /** A conta de quem hospeda, na primeira vez que entra (#127): dona na hora, sem esperar o próximo ligar. */
  | { type: "owner"; name: string };

/** O nome do escritório: uma linha, de 1 a 40 caracteres sem os espaços das pontas. */
export const OFFICE_NAME_MAX = 40;
/**
 * Uma linha, sem caracteres de controle nem os que mudam a direção do texto (ex.: U+202E): o nome só vira texto na tela,
 * mas com eles poderia aparecer diferente do que é.
 */
export const OfficeName = z
  .string()
  .trim()
  .min(1)
  .max(OFFICE_NAME_MAX)
  .regex(/^[^\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]*$/u);

/** As escolhas da pessoa ao criar o escritório. */
export const HostSettingsInput = z.object({
  name: z.string().max(200),
  mode: z.enum(["lan", "wan"]),
  lanAddress: z.string().min(1).max(64).nullable(),
  /** A senha do escritório (#42): null mantém a atual, "" tira, outro texto troca. Só vale para criar conta. */
  officePassword: z.string().max(200).nullable(),
  /** A planta, o visual e o piso (#126). */
  design: OfficeDesign,
});
export type HostSettingsInput = z.infer<typeof HostSettingsInput>;

/** O que a tela vê das escolhas gravadas: a porta é do app (escolhida ao criar), e o nome pode faltar num host.json antigo. */
export interface HostSettingsView {
  name: string | null;
  mode: "lan" | "wan";
  port: number;
  lanAddress: string | null;
  /** O escritório pede senha para criar conta (a senha em si nunca vai para a página). */
  hasOfficePassword: boolean;
  design: OfficeDesign;
}

/** O escritório deste computador: desligado, ligando, ligado ou desligando. */
export type HostState = "off" | "starting" | "on" | "stopping";

/** Um endereço deste computador que pode ir no convite. */
export interface HostAddressInfo {
  address: string;
  /** O nome da rede e o endereço, ex.: "Wi-Fi · 192.168.0.10". */
  label: string;
  kind: "lan" | "vpn";
}

/** O endereço que o app sugere para o convite: a rede local (Wi-Fi ou Ethernet) antes da VPN; sem rede, null. */
export function suggestedAddress(list: readonly HostAddressInfo[]): HostAddressInfo | null {
  return list.find((info) => info.kind === "lan") ?? list[0] ?? null;
}

/** Por qual protocolo o roteador abriu a porta (#51). */
export type MapVia = "upnp" | "pcp" | "nat-pmp";

export interface WanStatus {
  mapping: "mapped" | "no-gateway" | "refused" | "port-taken";
  /** Só com a porta aberta. */
  via: MapVia | null;
  externalIp: string | null;
  /** O IP que o roteador informa não é público (CGNAT ou dois roteadores em sequência). */
  notPublic: boolean;
}

/** O que a tela sabe do escritório deste computador (nunca o pino nem o convite de admin). */
export interface HostStatus {
  created: boolean;
  state: HostState;
  settings: HostSettingsView | null;
  /** A origem que vai nos convites, ex.: https://192.168.0.10:4600. */
  inviteOrigin: string | null;
  addresses: HostAddressInfo[];
  /** O endereço dos convites mudou desde a última vez que o escritório ligou. */
  addressChanged: { from: string; to: string } | null;
  wan: WanStatus | null;
  error: string | null;
  /** O último ligar falhou porque a porta salva está ocupada: a tela oferece "Usar outra porta". */
  portBusy: boolean;
  /** O pedido de administrador do Windows está aberto, para liberar o Firewall (#50). */
  askingFirewall: boolean;
}

export type HostConfigResult = { ok: true; status: HostStatus } | { ok: false; error: string };
