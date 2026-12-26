import type { ComponentChildren } from "preact";
import { PostIt } from "../../theme/postit";
import { nextChoice } from "./design-options";

export interface Choice<T> {
  value: T;
  title: string;
  /** A segunda linha do cartão. */
  line?: string;
  /** A imagem da amostra do piso (CSS), no lugar do cartão. */
  sample?: string;
}

/**
 * Um grupo em que se escolhe uma opção (#126), em cartões ou em amostras. Como um grupo de botões de rádio: o Tab entra na opção
 * escolhida, e as setas andam por elas.
 */
export function Choices<T extends string | null>({ label, value, options, onPick, class: extra = "" }: { label: string; value: T; options: readonly Choice<T>[]; onPick(value: T): void; class?: string }) {
  const at = options.findIndex((option) => option.value === value);
  const onKeyDown = (event: KeyboardEvent & { currentTarget: HTMLDivElement }) => {
    const next = nextChoice(event.key, at, options.length);
    if (next === null || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    onPick(options[next]!.value);
    event.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
  };
  const radio = (option: Choice<T>) => ({ role: "radio" as const, "aria-checked": option.value === value, tabIndex: option.value === value ? 0 : -1, onClick: () => onPick(option.value) });
  return (
    <div class={`host-modos ${extra}`} role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((option) =>
        option.sample ? (
          <button key={String(option.value)} {...radio(option)} type="button" class={`amostra${option.value === value ? " is-escolhido" : ""}`} style={{ backgroundImage: option.sample }} aria-label={option.title} title={option.title} />
        ) : (
          <PostIt
            key={String(option.value)}
            {...radio(option)}
            paper={option.value === value ? "verde" : "neutro"}
            size="pequeno"
            class={`host-modo${option.value === value ? " is-escolhido" : ""}`}
            label={`${option.title} · ${option.line}`}
            hint={null}
          >
            <span class="host-modo-titulo wf-titulo">{option.title}</span>
            <span class="host-modo-linha">{option.line}</span>
          </PostIt>
        ),
      )}
    </div>
  );
}

/** Um grupo de escolhas com o nome dele em cima. */
export function ChoiceField({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="host-escolha">
      <span aria-hidden="true">{label}</span>
      {children}
    </div>
  );
}
