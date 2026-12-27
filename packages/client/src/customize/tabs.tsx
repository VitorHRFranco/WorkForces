import { PostIt } from "../theme/postit";
import type { Paper } from "../theme/postit-class";

/**
 * Abas de post-it (spec 10). `aba`: cada aba tem a sua cor, e a ativa sobe com a borda branca. `sub`: as sub-partes ficam no papel
 * neutro, e a escolhida ganha a cor da aba (`paper`). As duas marcam a ativa com `aria-pressed`. `swatch`: um quadradinho com a cor
 * de agora, na sub-parte "Cor".
 */
export function Tabs<T extends string>({
  items,
  active,
  onChange,
  size = "aba",
  label,
}: {
  items: { id: T; label: string; paper: Paper; swatch?: string }[];
  active: T;
  onChange: (id: T) => void;
  size?: "aba" | "sub";
  label: string;
}) {
  return (
    <div class={size === "aba" ? "cz-abas" : "cz-subs"} role="group" aria-label={label}>
      {items.map((item) => {
        const chosen = item.id === active;
        return (
          <PostIt
            key={item.id}
            paper={size === "sub" && !chosen ? "neutro" : item.paper}
            size="pequeno"
            class={size === "aba" ? "cz-aba" : "cz-sub"}
            label={item.label}
            hint={null}
            chosen={chosen}
            onClick={() => onChange(item.id)}
          >
            {item.swatch && <span class="cz-cor-atual" style={{ background: item.swatch }} />}
            {item.label}
          </PostIt>
        );
      })}
    </div>
  );
}
