import { z } from "zod";
import { AgentLabel } from "./agent-label.js";
import { aiField } from "./ai.js";
import { AgentFrame, AgentState, AgentStatus } from "./bridge.js";
import { LIMITS, LOCAL_INPUT_MAX } from "./constants.js";
import { frameShape } from "./frame.js";
import { TerminalMouse } from "./mouse.js";
import { AiQuota } from "./quota.js";

/**
 * Canal local entre o app e o invólucro de um agente (named pipe no Windows, socket Unix nos outros):
 * uma mensagem JSON por linha. O invólucro não manda nada antes do `hello` do app.
 */
export const LOCAL_PROTOCOL_VERSION = 1;

export { LOCAL_INPUT_MAX };

export const LocalHello = z.object({ type: z.literal("hello"), protocol: z.number().int() });
export type LocalHello = z.infer<typeof LocalHello>;

/** Credenciais do escritório: só chegam por aqui, nunca pela linha de comando nem por arquivo. */
export const LocalStart = z.object({
  type: z.literal("start"),
  server: z.string().min(1).max(2048),
  token: z.string().min(1).max(200),
  label: z.string().min(1).max(LIMITS.maxLabelLength),
  secretPatterns: z.array(z.string().max(500)).max(50),
  /** Certificado (PEM) do escritório; opcional para aceitar o app antigo. Nulo = confia nas CAs do sistema. */
  anchor: z.string().min(1).max(16_384).nullable().optional(),
});
export type LocalStart = z.infer<typeof LocalStart>;

/** O painel do app abriu (ou fechou) neste agente: só então saem quadros pelo canal. */
export const LocalWatch = z.object({ type: z.literal("watch") });
export type LocalWatch = z.infer<typeof LocalWatch>;

export const LocalUnwatch = z.object({ type: z.literal("unwatch") });
export type LocalUnwatch = z.infer<typeof LocalUnwatch>;

/** Que parte de uma colagem a mensagem leva: a ponte põe as marcas do bracketed paste em volta, se o programa as pediu (#19). */
export const PastePart = z.enum(["whole", "start", "middle", "end"]);
export type PastePart = z.infer<typeof PastePart>;

/**
 * Digitação do dono no painel do app; é o único caminho, além do stdin local, até o PTY. `paste` é opcional: uma ponte de
 * antes dele ignora o campo e escreve o texto como digitação.
 */
export const LocalInput = z.object({ type: z.literal("input"), data: z.string().min(1).max(LOCAL_INPUT_MAX), paste: PastePart.optional() });
export type LocalInput = z.infer<typeof LocalInput>;

/** O dono rolou ou clicou no painel (#170). Só vai a uma ponte que manda `canMouse` no `info`. */
export const LocalMouse = z.object({ type: z.literal("mouse"), mouse: TerminalMouse });
export type LocalMouse = z.infer<typeof LocalMouse>;

/**
 * O dono viu o aviso no app (abriu o agente, clicou na notificação) (#72). Só vai a uma ponte que manda `attention` no
 * `info`: uma ponte antiga fecharia o canal com uma mensagem que não conhece.
 */
export const LocalSeen = z.object({ type: z.literal("seen") });
export type LocalSeen = z.infer<typeof LocalSeen>;

/**
 * O dono deixou um colega digitar neste agente, ou tirou (null) (#73). `name` só vai ao log da ponte. Só vai a uma ponte
 * que manda `canShare` no `info`: uma ponte antiga fecharia o canal com uma mensagem que não conhece.
 */
export const LocalShare = z.object({ type: z.literal("share"), userId: z.number().int().min(1).nullable(), name: z.string().max(64).optional() });
export type LocalShare = z.infer<typeof LocalShare>;

/** O dono deu outro nome ao agente, ou mandou encerrá-lo (#83). Só vão a uma ponte que manda `canManage` no `info`. */
export const LocalRename = z.object({ type: z.literal("rename"), label: AgentLabel });
export type LocalRename = z.infer<typeof LocalRename>;
export const LocalStop = z.object({ type: z.literal("stop") });
export type LocalStop = z.infer<typeof LocalStop>;

/** O dono quer ver a cota da IA deste agente (#92). Só vai a uma ponte que manda `canQuota` no `info`. */
export const LocalReadQuota = z.object({ type: z.literal("readQuota") });
export type LocalReadQuota = z.infer<typeof LocalReadQuota>;

export const AppToAgent = z.discriminatedUnion("type", [LocalHello, LocalStart, LocalWatch, LocalUnwatch, LocalInput, LocalMouse, LocalSeen, LocalShare, LocalRename, LocalStop, LocalReadQuota]);
export type AppToAgent = z.infer<typeof AppToAgent>;

/** O aviso de um agente (#72): terminou a vez, espera você, ou nada. */
export const AgentAttention = z.enum(["done", "waiting"]).nullable();
export type AgentAttention = z.infer<typeof AgentAttention>;

/** O aviso mudou (#72). Só o dono vê: vai ao app pelo canal local, nunca ao escritório. */
export const LocalAttention = z.object({ type: z.literal("attention"), kind: AgentAttention });
export type LocalAttention = z.infer<typeof LocalAttention>;

/** A resposta ao `readQuota` (#92), e só a ele: um app antigo nunca a recebe. É da conta do dono: nunca vai ao escritório. */
export const LocalQuota = z.object({ type: z.literal("quota"), quota: AiQuota.nullable(), pending: z.boolean() });
export type LocalQuota = z.infer<typeof LocalQuota>;

/** Quem usou o agente (#172). O nome é o que o dono viu ao liberar. */
export const AgentUser = z.object({ userId: z.number().int().min(1), name: z.string().max(64).optional() });
export type AgentUser = z.infer<typeof AgentUser>;

/** Resposta ao `hello` e a cada `start`; `label` e `office` ficam nulos até o `start`. */
export const LocalInfo = z.object({
  type: z.literal("info"),
  agentId: z.uuid(),
  label: z.string().max(LIMITS.maxLabelLength).nullable(),
  office: z.string().max(2048).nullable(),
  cols: frameShape.cols,
  rows: frameShape.rows,
  state: AgentState,
  /** O aviso de agora (#72); ausente numa ponte antiga. */
  attention: AgentAttention.optional(),
  /** A ponte entende `share` (#73); ausente numa ponte antiga. */
  canShare: z.boolean().optional(),
  /** A ponte entende `rename` e `stop` (#83); ausente numa ponte antiga. */
  canManage: z.boolean().optional(),
  /** A ponte sabe ler a cota da IA (#92); ausente numa ponte antiga. */
  canQuota: z.boolean().optional(),
  /** A ponte entende `mouse` (#170); ausente numa ponte antiga. */
  canMouse: z.boolean().optional(),
  /** Qual IA roda neste agente (#9); ausente numa ponte antiga: Claude. */
  ai: aiField,
  /** Quem a ponte aceita digitando agora (#73); null = ninguém. Ausente numa ponte antiga. */
  sharedWith: z.number().int().min(1).nullable().optional(),
  /** O colega que acabou de digitar ou clicar (#172); só no `info` que sai por isso. Ausente numa ponte antiga. */
  usedBy: AgentUser.optional(),
});
export type LocalInfo = z.infer<typeof LocalInfo>;

/** A ponte recusou o `hello` por versão: diz a dela antes de fechar, para o app parar de tentar (e não ficar no escuro). */
export const LocalRefused = z.object({ type: z.literal("refused"), reason: z.literal("protocol"), protocol: z.number().int() });
export type LocalRefused = z.infer<typeof LocalRefused>;

export const AgentToApp = z.discriminatedUnion("type", [LocalInfo, AgentFrame, AgentStatus, LocalRefused, LocalAttention, LocalQuota]);
export type AgentToApp = z.infer<typeof AgentToApp>;
