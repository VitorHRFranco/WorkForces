/**
 * A versão da conversa entre o app e o escritório: com outra, o app não entra e pede para atualizar. 3: as plantas (#126), cujos
 * móveis um app de antes não mostra nem contorna.
 */
export const PROTOCOL_VERSION = 3;
/** A versão da conversa dos agentes com o escritório, à parte: a do app muda sem derrubar os agentes já abertos. */
export const AGENT_PROTOCOL_VERSION = 2;

export const LIMITS = {
  maxCols: 500,
  maxRows: 200,
  maxFrameBytes: 256 * 1024,
  maxLabelLength: 64,
  maxChatLength: 1000,
  /** Mensagens de chat guardadas (só em memória). */
  chatHistory: 200,
} as const;

/** Códigos de fechamento de WebSocket usados pelo servidor (spec, seção 7). */
export const CLOSE_CODES = {
  invalidMessage: 4000,
  unauthorized: 4001,
  protocolMismatch: 4002,
  originNotAllowed: 4003,
  rateLimited: 4008,
  replacedByNewTab: 4009,
  /** Sem mesa livre para quem ainda não tem mesa (#68): o escritório comporta uma pessoa por mesa. */
  officeFull: 4010,
  /** Um admin tirou a pessoa do escritório (#71): ela perde a mesa e pode entrar de novo com a senha. */
  kicked: 4011,
  /** Um admin baniu a pessoa (#71): a conta fica desativada. */
  banned: 4012,
} as const;

/** Query do `/ws/client` com que o app diz que sabe escolher a mesa ao entrar (#68), com o valor "1". */
export const PICK_DESK_PARAM = "pickDesk";

/** Maior digitação numa mensagem só: do painel do app à ponte, e do colega liberado (#73) ao servidor e à ponte. */
export const LOCAL_INPUT_MAX = 4096;
