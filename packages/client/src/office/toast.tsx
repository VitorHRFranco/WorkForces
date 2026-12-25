import type { CSSProperties } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";

const TOAST_MS = 3_500;

/** Um aviso por vez, que nasce embaixo e some aos poucos; um novo toma o lugar do anterior. */
export function useToast(): { toast: { text: string; key: number } | null; show: (text: string) => void } {
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback((text: string) => {
    clearTimeout(timer.current);
    setToast((current) => ({ text, key: (current?.key ?? 0) + 1 }));
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, show };
}

export function Toast({ toast, class: extra, style }: { toast: { text: string; key: number } | null; class: string; style?: CSSProperties }) {
  if (!toast) return null;
  return (
    // Chave nova a cada aviso: a animação recomeça.
    <div key={toast.key} class={`wf-toast ${extra}`} role="alert" style={{ ...style, animationDuration: `${TOAST_MS}ms` }}>
      {toast.text}
    </div>
  );
}
