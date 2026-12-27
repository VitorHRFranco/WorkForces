import { compareVersions, latestNews, NEWS } from "@workforces/protocol";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { lang, t } from "../i18n";
import { Modal } from "../office/modal";
import { PostIt } from "../theme/postit";
import { kindFor, kindsOf, type NewsKind, nextVersion } from "./pick";
import "./news.css";

const RELEASES_URL = "https://github.com/VitorHRFranco/WorkForces/releases";
const RESIZE_MS = 240;

/**
 * As novidades (#137): uma versão por vez, com um botão para cada uma das últimas na lateral e, em cada uma, uma aba para as coisas
 * novas e outra para as melhorias e correções (#154). `since`: a última que a pessoa viu, e as mais novas que ela ganham uma bolinha
 * até serem abertas; null, sem bolinhas, para reler. `action`: o texto do botão que fecha.
 */
export function NewsModal({ since, current, action, onClose }: { since: string | null; current: string; action: string; onClose: () => void }) {
  const releases = latestNews(NEWS, current);
  const [version, setVersion] = useState(releases[0]!.version);
  const [opened, setOpened] = useState<readonly string[]>([version]);
  const [wanted, setWanted] = useState<NewsKind>("items");
  const release = releases.find((one) => one.version === version)!;
  const kinds = kindsOf(release);
  const kind = kindFor(release, wanted);
  const id = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const kindTabs = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  // O botão já nasce com o foco (o Modal o daria às versões).
  useEffect(() => foot.current?.querySelector("button")?.focus(), []);

  // A altura é a do conteúdo, até o limite do CSS, e desliza da anterior para a nova.
  const height = useRef(0);
  const sheet = () => tabs.current!.closest<HTMLElement>(".modal")!;
  useLayoutEffect(() => {
    const from = height.current;
    if (from === 0 || document.documentElement.classList.contains("sem-animacao")) return;
    const box = sheet();
    box.classList.add("is-sizing");
    const slide = box.animate([{ height: `${from}px` }, { height: `${box.offsetHeight}px` }], { duration: RESIZE_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    slide.onfinish = () => box.classList.remove("is-sizing");
    return () => slide.cancel();
  }, [version, kind]);
  const pick = (next: string) => {
    if (next === version) return;
    height.current = sheet().offsetHeight;
    setVersion(next);
    setOpened([...opened, next]);
  };
  const pickKind = (next: NewsKind) => {
    if (next === kind) return;
    height.current = sheet().offsetHeight;
    setWanted(next);
  };

  return (
    <Modal title={t("news.title", { version })} class="news" actions={null} onClose={onClose}>
      <div
        class="news-versions"
        role="tablist"
        aria-label={t("news.versions")}
        aria-orientation="vertical"
        ref={tabs}
        onKeyDown={(event) => {
          const next = nextVersion(releases.map((release) => release.version), version, event.key);
          if (next === null) return;
          event.preventDefault();
          pick(next);
          tabs.current?.querySelector<HTMLElement>(`[data-version="${next}"]`)?.focus();
        }}
      >
        {releases.map(({ version: one }) => {
          const unseen = since !== null && compareVersions(one, since) > 0 && !opened.includes(one);
          return (
            <button
              key={one}
              type="button"
              role="tab"
              class={unseen ? "news-version is-unseen" : "news-version"}
              id={`${id}-${one}`}
              data-version={one}
              aria-label={t(unseen ? "news.versionNew" : "news.version", { version: one })}
              aria-selected={one === version}
              aria-controls={`${id}-versao`}
              tabIndex={one === version ? 0 : -1}
              onClick={() => pick(one)}
            >
              {one}
            </button>
          );
        })}
      </div>
      <div class="news-release" role="tabpanel" id={`${id}-versao`} aria-labelledby={`${id}-${version}`}>
        <div
          class="news-kinds"
          role="tablist"
          aria-label={t("news.kinds")}
          ref={kindTabs}
          onKeyDown={(event) => {
            const next = kinds.find((one) => one !== kind);
            if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || !next) return;
            event.preventDefault();
            pickKind(next);
            kindTabs.current?.querySelector<HTMLElement>(`[data-kind="${next}"]`)?.focus();
          }}
        >
          {kinds.map((one) => (
            <button
              key={one}
              type="button"
              role="tab"
              class="news-kind"
              id={`${id}-${one}`}
              data-kind={one}
              aria-selected={one === kind}
              aria-controls={`${id}-lista`}
              tabIndex={one === kind ? 0 : -1}
              onClick={() => pickKind(one)}
            >
              {t(`news.${one}`)}
            </button>
          ))}
        </div>
        {/* Com o foco, a lista rola pelas setas quando não cabe na janela. Cada aba de cada versão começa do alto. */}
        <div class="news-list" role="tabpanel" id={`${id}-lista`} aria-labelledby={`${id}-${kind}`} tabIndex={0} key={`${version}-${kind}`}>
          <ul>
            {release[kind].map((item) => (
              <li key={item.title.en}>
                <strong>{item.title[lang()]}</strong>
                {item.text[lang()]}
              </li>
            ))}
          </ul>
        </div>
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
