/** As cores de papel do post-it (variáveis `--wf-<papel>` em theme.css). */
export type Paper = "amarelo" | "rosa" | "vermelho" | "azul" | "verde" | "laranja" | "roxo" | "neutro" | "escuro" | "escuro-2" | "claude" | "codex" | "gemini";

export const PAPERS: readonly Paper[] = ["amarelo", "rosa", "vermelho", "azul", "verde", "laranja", "roxo", "neutro", "escuro", "escuro-2", "claude", "codex", "gemini"];

/** `grande`: os botões da pilha; `pequeno`: minis, abas e opções; `menu`: os post-its largos da tela inicial. */
export type PostItSize = "grande" | "pequeno" | "menu";

/** As classes de um post-it: `wf-postit wf-<tamanho> wf-p-<papel>`, mais `is-chosen` e as extras. */
export function postItClass({ paper, size = "pequeno", chosen, extra }: { paper: Paper; size?: PostItSize; chosen?: boolean; extra?: string }): string {
  const classes = ["wf-postit", `wf-${size}`, `wf-p-${paper}`];
  if (chosen) classes.push("is-chosen");
  if (extra) classes.push(extra);
  return classes.join(" ");
}
