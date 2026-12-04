import type { Appearance } from "@workforces/protocol";
import { useState } from "preact/hooks";
import { CharacterPreview } from "../../customize/character-preview";
import { randomAppearance } from "../../customize/options";
import { Icon } from "../../theme/icon";
import { PostIt } from "../../theme/postit";

/** O palco da tela inicial (spec 9): a personagem parada de frente, respirando, sobre o piso de madeira do jogo, e o nome embaixo. */
export function Stage({ appearance, name, onCustomize }: { appearance: Appearance | null; name: string | null; onCustomize: () => void }) {
  // Sem aparência salva, a mesma ideia do Personalizar ao abrir: uma aleatória (fixa enquanto a tela estiver aberta).
  const [fallback] = useState(() => randomAppearance());
  return (
    <section class="palco" aria-label="Seu personagem">
      <div class="palco-piso">
        <div class="palco-personagem">
          <CharacterPreview appearance={appearance ?? fallback} pose="palco" />
        </div>
      </div>
      <div class="palco-nome">
        {name && <span class="wf-titulo">{name}</span>}
        <PostIt paper="rosa" size="pequeno" class="palco-personalizar" label="Personalizar seu personagem" onClick={onCustomize}>
          <Icon name="camisa" size={20} />
        </PostIt>
      </div>
    </section>
  );
}
