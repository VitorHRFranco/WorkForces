import type { Lang } from "@workforces/protocol";
import { useEffect, useRef, useState } from "preact/hooks";
import { chooseLanguage, lang, t } from "../../i18n";
import { Flag } from "../../theme/flags";
import { Icon } from "../../theme/icon";
import { PostIt } from "../../theme/postit";

const LANGS: { lang: Lang; label: string }[] = [
  { lang: "pt-BR", label: "Português" },
  { lang: "en", label: "English" },
];

/**
 * Os post-its pequenos do pé do menu inicial (#40): Idioma, que abre as bandeiras ao lado, Novidades (#137) e Créditos. O idioma se
 * escolhe aqui e fica (não há troca no rodapé nem no menu Escritório). Esc, clique fora ou clicar de novo no Idioma recolhe.
 */
export function MenuExtras({ onNews, onCredits }: { onNews: () => void; onCredits: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onDown = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <div class="menu-extras">
      <div class="menu-idioma" ref={box}>
        <PostIt paper="escuro-2" size="pequeno" class="menu-extra" label={t("launcher.language")} hint={null} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="idioma" size={18} /> {t("launcher.language")}
        </PostIt>
        {open && (
          <span class="menu-bandeiras" role="group" aria-label={t("launcher.language")}>
            {LANGS.map((item) => (
              <PostIt
                key={item.lang}
                paper="escuro-2"
                size="pequeno"
                class="wf-mini-btn menu-bandeira"
                label={item.label}
                chosen={lang() === item.lang}
                onClick={() => {
                  chooseLanguage(item.lang);
                  setOpen(false);
                }}
              >
                <Flag lang={item.lang} />
              </PostIt>
            ))}
          </span>
        )}
      </div>
      <PostIt paper="escuro-2" size="pequeno" class="menu-extra" label={t("news.open")} hint={null} onClick={onNews}>
        <Icon name="novidades" size={18} /> {t("news.open")}
      </PostIt>
      <PostIt paper="escuro-2" size="pequeno" class="menu-extra" label={t("launcher.credits")} hint={null} onClick={onCredits}>
        <Icon name="creditos" size={18} /> {t("launcher.credits")}
      </PostIt>
    </div>
  );
}
