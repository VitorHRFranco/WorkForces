import { RAMPS } from "@workforces/protocol";
import type { Family } from "../game/compose";
import { colorName } from "./color-names";
import { sortedSwatches } from "./options";
import { t } from "../i18n";

/** O valor que o `<input type="color">` mostra: a cor livre, ou o tom do meio da cor pronta. */
export function hexOf(family: Family, color: string): string {
  if (color.startsWith("#")) return color;
  const ramp = (RAMPS[family].named as Record<string, readonly string[]>)[color];
  return ramp ? ramp[Math.floor(ramp.length / 2)]! : "#000000";
}

/**
 * As amostras de cor (spec 10), ordenadas por tom; a escolhida ganha um anel branco. A última é a "Outra cor" livre (fica de
 * hoje). `nameOf` dá o nome acessível de cada amostra (padrão: "<rótulo>: <cor>").
 */
export function SwatchRow({
  label,
  family,
  value,
  onChange,
  free = true,
  nameOf = (name) => `${label}: ${colorName(name)}`,
}: {
  label: string;
  family: Family;
  value: string;
  onChange: (color: string) => void;
  free?: boolean;
  nameOf?: (name: string, index: number) => string;
}) {
  const isFree = value.startsWith("#");
  return (
    <div class="cz-amostras">
      {sortedSwatches(family).map(({ name, hex }, index) => (
        <button
          key={name}
          type="button"
          class="cz-amostra"
          title={family === "skin" ? nameOf(name, index) : colorName(name)}
          aria-label={nameOf(name, index)}
          aria-pressed={value === name}
          style={{ background: hex }}
          onClick={() => onChange(name)}
        />
      ))}
      {free && (
        <label class={isFree ? "cz-outra is-chosen" : "cz-outra"} title={t("cz.otherColor")}>
          <input type="color" aria-label={t("cz.otherColorOf", { label })} value={hexOf(family, value)} onInput={(event) => onChange((event.target as HTMLInputElement).value.toLowerCase())} />
        </label>
      )}
    </div>
  );
}
