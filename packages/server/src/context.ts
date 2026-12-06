import type { ServerConfig } from "./config.js";
import type { PinSource } from "./tls/pin.js";

/** O que pode mudar com o servidor no ar (o console do servidor dedicado, #45): os admins e a senha do escritório. */
export interface OfficeSettings {
  officePassword: string | null;
  /** As chaves dos nomes (`nameKeyOf`) de quem é admin. */
  admins: Set<string>;
}

export interface AppContext {
  config: ServerConfig;
  /** Nasce da `config`; o console muda aqui, e quem lê olha a cada pedido. */
  office: OfficeSettings;
  now: () => number;
  /** Nunca recebe conteúdo de quadros, senhas, tokens, ids de sessão nem códigos de convite. */
  log: (message: string) => void;
  /** O pino do certificado que vai nos convites; `null` quando o endereço não usa certificado próprio nem de CA interna. */
  pin: PinSource | null;
}
