import { RAMPS } from "@workforces/protocol";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { Family } from "../game/compose";
import { colorName } from "./color-names";
import { eyeLabel, sortedSwatches } from "./options";
import { throttle } from "./pace";
import { t } from "../i18n";

/** O valor que o `<input type="color">` mostra: a cor livre, ou o tom do meio da cor pronta. */
export function hexOf(family: Family, color: string): string {
  if (color.startsWith("#")) return color;
  const ramp = (RAMPS[family].named as Record<string, readonly string[]>)[color];
  return ramp ? ramp[Math.floor(ramp.length / 2)]! : "#000000";
}

/** O nome de uma cor pronta: os olhos têm os deles ("Mel", "Azul-claro"). */
const nameIn = (family: Family, name: string): string => (family === "eyes" ? eyeLabel(name) : colorName(name));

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
  nameOf = (name) => `${label}: ${nameIn(family, name)}`,
}: {
  label: string;
  family: Family;
  value: string;
  onChange: (color: string) => void;
  free?: boolean;
  nameOf?: (name: string, index: number) => string;
}) {
  const isFree = value.startsWith("#");
  // O seletor do Chromium escreve a cor no campo e dispara "input" a cada movimento do mouse; o personagem muda no máximo a
  // cada FREE_COLOR_MS, e ao fechar o seletor a última cor vai na hora. O campo não é controlado (`value`): o Preact
  // reescreveria nele, a cada desenho, a cor que ainda não chegou ao personagem, e desfaria a escolha do seletor no meio do
  // arrasto. Fora do arrasto, o campo segue a cor escolhida.
  const inputRef = useRef<HTMLInputElement>(null);
  const picking = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const pace = useMemo(() => throttle<string>((color) => onChangeRef.current(color), FREE_COLOR_MS), []);
  useEffect(() => () => pace.flush(), []);
  const shown = hexOf(family, value);
  useEffect(() => {
    if (!picking.current && inputRef.current) inputRef.current.value = shown;
  }, [shown]);
  return (
    <div class="cz-amostras">
      {sortedSwatches(family).map(({ name, hex }, index) => (
        <button
          key={name}
          type="button"
          class="cz-amostra"
          title={family === "skin" ? nameOf(name, index) : nameIn(family, name)}
          aria-label={nameOf(name, index)}
          aria-pressed={value === name}
          style={{ background: hex }}
          onClick={() => {
            pace.cancel();
            picking.current = false;
            onChange(name);
          }}
        />
      ))}
      {free && (
        <label class={isFree ? "cz-outra is-chosen" : "cz-outra"} title={t("cz.otherColor")}>
          <input
            type="color"
            aria-label={t("cz.otherColorOf", { label })}
            ref={inputRef}
            defaultValue={shown}
            onInput={(event) => {
              picking.current = true;
              pace.push(event.currentTarget.value.toLowerCase());
            }}
            onChange={(event) => {
              picking.current = false;
              pace.push(event.currentTarget.value.toLowerCase());
              pace.flush();
            }}
          />
        </label>
      )}
    </div>
  );
}
