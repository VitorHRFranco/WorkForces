import { z } from "zod";
import { LIMITS } from "./constants.js";

/** O máximo de linhas numa mensagem da roda: uma rajada maior se perde. */
export const WHEEL_MAX_LINES = 60;

const cell = {
  /** Coluna e linha na tela do agente, a partir de 0. */
  col: z.number().int().min(0).max(LIMITS.maxCols - 1),
  row: z.number().int().min(0).max(LIMITS.maxRows - 1),
};

/**
 * O que quem pode digitar fez com o mouse no terminal do painel (#170). Diz a intenção, e não os bytes: só a ponte sabe se o
 * programa pediu o mouse; se não pediu, a roda mexe no histórico que ela guarda.
 */
export const TerminalMouse = z.discriminatedUnion("kind", [
  /** `lines` negativo rola para cima. */
  z.object({
    kind: z.literal("wheel"),
    lines: z
      .number()
      .int()
      .min(-WHEEL_MAX_LINES)
      .max(WHEEL_MAX_LINES)
      .refine((lines) => lines !== 0, "rolagem de nada"),
    ...cell,
  }),
  /** O botão esquerdo, apertado e solto na mesma célula. */
  z.object({ kind: z.literal("click"), ...cell }),
  /** Voltar ao fim do histórico. */
  z.object({ kind: z.literal("end") }),
]);
export type TerminalMouse = z.infer<typeof TerminalMouse>;
