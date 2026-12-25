import { NEWS, newsSince, type NewsItem } from "@workforces/protocol";
import { useEffect, useRef, useState } from "preact/hooks";
import { lang, t } from "../i18n";
import { Modal } from "../office/modal";
import { PostIt } from "../theme/postit";
import "./news.css";

const RELEASES_URL = "https://github.com/VitorHRFranco/WorkForces/releases";

function Items({ items }: { items: readonly NewsItem[] }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item.title.en}>
          <strong>{item.title[lang()]}</strong>
          {item.text[lang()]}
        </li>
      ))}
    </ul>
  );
}

/**
 * As novidades (#137), na folha de papel das Configurações: a versão mais nova no título e as anteriores embaixo. `since`: a
 * última que a pessoa viu; null mostra as últimas, para reler. `action`: o texto do botão que fecha.
 */
export function NewsModal({ since, current, action, onClose }: { since: string | null; current: string; action: string; onClose: () => void }) {
  const { shown, more } = newsSince(NEWS, since, current);
  const foot = useRef<HTMLDivElement>(null);
  // O botão já nasce com o foco (o Modal o daria à lista), sem o anel até a pessoa usar o Tab.
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    foot.current?.querySelector("button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") setKeyboard(true);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <Modal title={t("news.title", { version: shown[0]!.version })} look="ficha" class="news" quietFocus={!keyboard} onClose={onClose}>
      {/* Com o foco, a lista rola pelas setas quando não cabe na janela. */}
      <div class="news-list" tabIndex={0}>
        {shown.map((release, index) =>
          index === 0 ? (
            <Items key={release.version} items={release.items} />
          ) : (
            <section key={release.version}>
              <h3>{t("news.also", { version: release.version })}</h3>
              <Items items={release.items} />
            </section>
          ),
        )}
        {more && <p>{t("news.more")}</p>}
      </div>
      <div class="news-foot" ref={foot}>
        <a href={RELEASES_URL} target="_blank" rel="noreferrer">
          {t("news.all")}
        </a>
        <PostIt paper="amarelo" size="pequeno" class="news-close" label={action} hint={null} onClick={onClose}>
          {action}
        </PostIt>
      </div>
    </Modal>
  );
}
