import { z } from "zod";
import { AgentLabel } from "./agent-label.js";
import { aiField } from "./ai.js";
import { LIMITS, LOCAL_INPUT_MAX } from "./constants.js";
import { frameBoundsError, frameShape } from "./frame.js";
import { TerminalMouse } from "./mouse.js";

export const AgentState = z.enum(["working", "idle"]);
export type AgentState = z.infer<typeof AgentState>;

export const AgentHello = z.object({
  type: z.literal("hello"),
  protocol: z.number().int(),
  kind: z.literal("agent"),
  agentId: z.uuid(),
  label: z.string().min(1).max(LIMITS.maxLabelLength),
  cols: frameShape.cols,
  rows: frameShape.rows,
  /** A ponte sabe deixar um colega digitar (#73): entende `remoteInput` e `shareRevoked`. Ponte antiga não manda. */
  canShare: z.boolean().optional(),
  /** A ponte entende `remoteMouse` (#170). Ponte antiga não manda. */
  canMouse: z.boolean().optional(),
  /** Qual IA roda neste agente (#9). */
  ai: aiField,
});
export type AgentHello = z.infer<typeof AgentHello>;

export const AgentFrame = z.object({ type: z.literal("frame"), ...frameShape }).superRefine((frame, ctx) => {
  const error = frameBoundsError(frame);
  if (error) ctx.addIssue({ code: "custom", message: error });
});
export type AgentFrame = z.infer<typeof AgentFrame>;

export const AgentStatus = z.object({ type: z.literal("status"), state: AgentState });
export type AgentStatus = z.infer<typeof AgentStatus>;

/** Primeira mensagem de qualquer conexão da ponte: só existe o hello de agente. */
export const BridgeHello = AgentHello;
export type BridgeHello = AgentHello;

/** O dono deixou um colega digitar neste agente, ou tirou (null) (#73). A permissão nasce no app do dono. */
export const ShareChanged = z.object({ type: z.literal("shareChanged"), userId: z.number().int().min(1).nullable() });
export type ShareChanged = z.infer<typeof ShareChanged>;

/** O dono deu outro nome ao agente (#83). Só vai a um servidor que anunciou `FEATURE_AGENT_RENAME` (o app confere antes). */
export const AgentRenamed = z.object({ type: z.literal("renamed"), label: AgentLabel });
export type AgentRenamed = z.infer<typeof AgentRenamed>;

/** Tudo o que a conexão de um agente pode mandar ao servidor. */
export const AgentToServer = z.discriminatedUnion("type", [AgentHello, AgentFrame, AgentStatus, ShareChanged, AgentRenamed]);
export type AgentToServer = z.infer<typeof AgentToServer>;

export const Viewers = z.object({ type: z.literal("viewers"), n: z.number().int().min(0) });
export type Viewers = z.infer<typeof Viewers>;

/**
 * O que o colega liberado digitou (#73). É o único caminho do servidor até o PTY, e só para uma ponte que anunciou
 * `canShare`: a ponte escreve só se `userId` é quem o dono liberou agora (a segunda trava, que não depende do servidor).
 */
export const RemoteInput = z.object({ type: z.literal("remoteInput"), userId: z.number().int().min(1), data: z.string().min(1).max(LOCAL_INPUT_MAX) });
export type RemoteInput = z.infer<typeof RemoteInput>;

/** O colega liberado rolou ou clicou (#170). Só vai a uma ponte que anunciou `canMouse`, e passa pela mesma trava do `remoteInput`. */
export const RemoteMouse = z.object({ type: z.literal("remoteMouse"), userId: z.number().int().min(1), mouse: TerminalMouse });
export type RemoteMouse = z.infer<typeof RemoteMouse>;

/** A permissão acabou do lado do servidor (o colega saiu da mesa ou do escritório, a mesa fechou) (#73). */
export const ShareRevoked = z.object({ type: z.literal("shareRevoked") });
export type ShareRevoked = z.infer<typeof ShareRevoked>;

export const ServerToAgent = z.discriminatedUnion("type", [Viewers, RemoteInput, RemoteMouse, ShareRevoked]);
export type ServerToAgent = z.infer<typeof ServerToAgent>;
