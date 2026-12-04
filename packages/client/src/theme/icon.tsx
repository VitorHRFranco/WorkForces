import { ICONS, type IconName } from "./icons";

/**
 * Um símbolo cheio (spec 7.4), na cor do texto (`currentColor`); os detalhes vazados usam a cor do papel (`--paper`).
 * O `dangerouslySetInnerHTML` é seguro aqui: o markup são as constantes de icons.ts, nunca texto vindo de fora.
 */
export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}
