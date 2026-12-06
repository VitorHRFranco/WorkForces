import { RAMPS } from "@workforces/protocol";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Family } from "../game/compose";
import { colorName } from "./color-names";
import { sortedSwatches } from "./options";
import { throttle } from "./pace";
import { t } from "../i18n";

/** O valor que o `<input type="color">` mostra: a cor livre, ou o tom do meio da cor pronta. */
export function hexOf(family: Family, color: string): string {
  if (color.startsWith("#")) return color;
  const ramp = (RAMPS[family].named as Record<string, readonly string[]>)[color];
  return ramp ? ramp[Math.floor(ramp.length / 2)]! : "#000000";
}

/** De quanto em quanto tempo, no máximo, arrastar a "Outra cor" troca o personagem: cada troca remonta a prévia. */
const FREE_COLOR_MS = 100;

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
  // O seletor nativo dispara a cada movimento do mouse: o quadradinho segue o mouse (`draft`), e o personagem muda no
  // máximo a cada FREE_COLOR_MS; ao fechar o seletor, a última cor vai na hora.
  const [draft, setDraft] = useState<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const pace = useMemo(() => throttle<string>((color) => onChangeRef.current(color), FREE_COLOR_MS), []);
  useEffect(() => () => pace.flush(), []);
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
          onClick={() => {
            pace.cancel();
            setDraft(null);
            onChange(name);
          }}
        />
      ))}
      {free && (
        <label class={isFree ? "cz-outra is-chosen" : "cz-outra"} title={t("cz.otherColor")}>
          <input
            type="color"
            aria-label={t("cz.otherColorOf", { label })}
            value={draft ?? hexOf(family, value)}
            onInput={(event) => {
              const color = (event.target as HTMLInputElement).value.toLowerCase();
              setDraft(color);
              pace.push(color);
            }}
            onChange={() => {
              pace.flush();
              setDraft(null);
            }}
          />
        </label>
      )}
    </div>
  );
}
