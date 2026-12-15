import { bridge } from "./bridge";

/**
 * Animações da interface (#81): a escolha é do app (Esc → Configurações), não do "reduzir movimento" do sistema.
 * Desligadas, a classe `sem-animacao` no <html> zera as animações e transições no CSS.
 */
export function applyAnimations(on: boolean): void {
  document.documentElement.classList.toggle("sem-animacao", !on);
}

/** Lê a escolha gravada no perfil; sem resposta, ficam ligadas. */
export async function loadAnimations(): Promise<boolean> {
  try {
    const on = (await bridge?.prefs?.animations?.get()) ?? true;
    applyAnimations(on);
    return on;
  } catch {
    applyAnimations(true);
    return true;
  }
}
