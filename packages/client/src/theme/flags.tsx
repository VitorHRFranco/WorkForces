import type { Lang } from "@workforces/protocol";

const US_STRIPE = 24 / 13;

/**
 * As bandeiras do seletor de idioma (#40): Brasil para Português, EUA para English. Desenho simplificado, só com rect, path e
 * circle; decorativas (o nome do idioma fica no rótulo do botão).
 */
export function Flag({ lang }: { lang: Lang }) {
  return (
    <svg class="wf-flag" viewBox="0 0 34 24" width="34" height="24" aria-hidden="true" focusable="false">
      {lang === "pt-BR" ? (
        <>
          <rect width="34" height="24" fill="#2fa84f" />
          <path d="M17 3 31 12 17 21 3 12z" fill="#ffe24a" />
          <circle cx="17" cy="12" r="5.2" fill="#1f4fa8" />
          <path d="M12 11.2c3-.9 7-.6 10 1" fill="none" stroke="#fbfaf5" stroke-width="1.2" />
        </>
      ) : (
        <>
          <rect width="34" height="24" fill="#fbfaf5" />
          {Array.from({ length: 7 }, (_, i) => (
            <rect key={i} y={i * 2 * US_STRIPE} width="34" height={US_STRIPE} fill="#d9434b" />
          ))}
          <rect width="15" height="13" fill="#2c4a9a" />
          {Array.from({ length: 9 }, (_, i) => (
            <circle key={i} cx={3 + (i % 3) * 4.5} cy={3 + Math.floor(i / 3) * 3.5} r="0.9" fill="#fbfaf5" />
          ))}
        </>
      )}
    </svg>
  );
}
