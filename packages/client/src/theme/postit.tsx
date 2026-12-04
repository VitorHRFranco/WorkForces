import type { ButtonHTMLAttributes, ComponentChildren } from "preact";
import { postItClass, type Paper, type PostItSize } from "./postit-class";

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "class" | "children" | "label" | "type">;

/** Um botão de papel colorido com o cantinho dobrado (spec 7.3). O nome acessível é sempre o `label`. */
export function PostIt({
  paper,
  size,
  chosen,
  class: extra,
  label,
  hint,
  children,
  ...rest
}: { paper: Paper; size?: PostItSize; chosen?: boolean; class?: string; label: string; hint?: string; children: ComponentChildren } & ButtonProps) {
  return (
    <button
      {...rest}
      type="button"
      class={postItClass({ paper, size, chosen, extra })}
      aria-label={label}
      title={hint ?? label}
      {...(chosen === undefined ? {} : { "aria-pressed": chosen })}
    >
      <span class="wf-postit-face">{children}</span>
    </button>
  );
}
