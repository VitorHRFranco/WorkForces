import type { ComponentChildren } from "preact";
import { createPortal } from "preact/compat";

let stack: HTMLDivElement | null = null;

/** Uma pilha só, no alto do palco, para todos os avisos curtos: um embaixo do outro, sem se cobrirem (#64). */
function avisoStack(): HTMLDivElement {
  if (!stack || !stack.isConnected) {
    stack = document.createElement("div");
    stack.className = "wf-avisos";
    document.body.appendChild(stack);
  }
  return stack;
}

/** Aviso curto (rótulo escuro no alto, que some sozinho): o do Chamar agente, o de menção, o de "sem caminho"… */
export function Aviso({ tone, children }: { tone?: string; children: ComponentChildren }) {
  return createPortal(
    <p class={tone ? `wf-aviso ${tone}` : "wf-aviso"} role="status">
      {children}
    </p>,
    avisoStack(),
  );
}
