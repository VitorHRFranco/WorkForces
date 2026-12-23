import type { ButtonHTMLAttributes, ComponentChildren } from "preact";
import { postItClass, type Paper, type PostItSize } from "./postit-class";

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "class" | "children" | "label" | "type">;

/**
 * Um botão de papel colorido com o cantinho dobrado (spec 7.3). O nome acessível é sempre o `label`.
 * `submit`: é o botão que envia o formulário.
 * `hint` é a dica nativa (`title`); sem ela, a dica é o próprio `label`, e `null` tira a dica (quem mostra um balão próprio).
 */
export function PostIt({
  paper,
  size,
  chosen,
  class: extra,
  label,
  hint,
  submit = false,
  children,
  ...rest
}: { paper: Paper; size?: PostItSize; chosen?: boolean; class?: string; label: string; hint?: string | null; submit?: boolean; children: ComponentChildren } & ButtonProps) {
  return (
    <button
      {...rest}
      type={submit ? "submit" : "button"}
      class={postItClass({ paper, size, chosen, extra })}
      aria-label={label}
      title={hint === null ? undefined : (hint ?? label)}
      {...(chosen === undefined ? {} : { "aria-pressed": chosen })}
    >
      <span class="wf-postit-face">{children}</span>
    </button>
  );
}
