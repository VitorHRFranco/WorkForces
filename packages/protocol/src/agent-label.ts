import { z } from "zod";

/** Até quantos caracteres cabe o nome que a pessoa dá a um agente (#83). */
export const AGENT_LABEL_MAX = 40;

/** O nome novo de um agente (#83): uma linha de texto visível, sem controle nem marca de direção (vai para a tela dos outros). */
export const AgentLabel = z
  .string()
  .min(1)
  .max(AGENT_LABEL_MAX)
  .refine((text) => text === text.trim(), "sem espaços nas pontas")
  .refine((text) => !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(text), "sem caracteres de controle")
  .refine((text) => /[^\p{C}\p{Z}\p{M}]/u.test(text), "precisa de algum caractere visível");
