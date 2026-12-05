import { useRef, useState } from "preact/hooks";
import { t } from "../i18n";

export function CopyField({ value }: { value: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState<"copy.copy" | "copy.copied" | "copy.selected">("copy.copy");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setLabel("copy.copied");
    } catch {
      input.current?.select();
      setLabel("copy.selected"); // sem área de transferência (ex.: http fora de localhost): seleciona para Ctrl+C
    }
  };
  return (
    <div class="copy">
      <input ref={input} readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" onClick={copy}>
        {t(label)}
      </button>
    </div>
  );
}
