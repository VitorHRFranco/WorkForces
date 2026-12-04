import type { Appearance } from "@workforces/protocol";
import { CharacterPreview } from "../../customize/character-preview";

/**
 * O palco da tela inicial (spec 9): a personagem parada de frente, respirando, sobre o piso de madeira do jogo, e o nome embaixo.
 * Sem botão de personalizar aqui: o post-it grande "Personalizar" do menu já faz isso (decisão do autor, 04/12/2026).
 */
export function Stage({ appearance, name }: { appearance: Appearance; name: string | null }) {
  return (
    <section class="palco" aria-label="Seu personagem">
      <div class="palco-piso">
        <div class="palco-personagem">
          <CharacterPreview appearance={appearance} pose="palco" />
        </div>
      </div>
      <div class="palco-nome">{name && <span class="wf-titulo">{name}</span>}</div>
    </section>
  );
}
