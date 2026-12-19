import "./site.css";
import { detectPlatform } from "./platform.ts";

function showDownload(): void {
  const platform = detectPlatform(navigator.userAgent);
  for (const link of document.querySelectorAll<HTMLElement>("[data-platform]")) link.hidden = link.dataset.platform !== platform;
  for (const link of document.querySelectorAll<HTMLElement>("[data-also]")) link.hidden = link.dataset.also === platform;
  // Para os outros sistemas, o botão já leva à lista de downloads.
  document.querySelector<HTMLElement>(".outros")!.hidden = platform === "other";
}

/** As cenas viram abas: só a escolhida aparece, e só o vídeo dela é baixado e toca. */
function demoTabs(): void {
  const root = document.querySelector<HTMLElement>(".demos")!;
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls")!)!);
  const videos = panels.map((panel) => panel.querySelector("video")!);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let current = 0;
  let visible = false;

  const play = (): void => {
    videos.forEach((video, i) => {
      // Com "reduzir movimento", nada toca sozinho: ficam os controles.
      video.controls = still.matches;
      if (i === current && visible && !still.matches) video.play().catch(() => {});
      else video.pause();
    });
  };
  const choose = (index: number): void => {
    current = index;
    tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i]!.hidden = i !== index;
    });
    if (videos[index]!.readyState > 0) videos[index]!.currentTime = 0;
    play();
  };

  root.classList.add("com-abas");
  tabs.forEach((tab, i) => {
    panels[i]!.setAttribute("role", "tabpanel");
    panels[i]!.setAttribute("aria-labelledby", tab.id);
    tab.addEventListener("click", () => choose(i));
    tab.addEventListener("keydown", (event) => {
      const next = (i + 1) % tabs.length;
      const previous = (i + tabs.length - 1) % tabs.length;
      const to = { ArrowDown: next, ArrowRight: next, ArrowUp: previous, ArrowLeft: previous, Home: 0, End: tabs.length - 1 }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      choose(to);
      tabs[to]!.focus();
    });
  });
  still.addEventListener("change", play);
  // Fora da tela, o vídeo para (e, até a pessoa chegar nele, nem é baixado).
  const onScreen = (entries: IntersectionObserverEntry[]): void => {
    visible = entries.at(-1)!.isIntersecting;
    play();
  };
  new IntersectionObserver(onScreen, { threshold: 0.3 }).observe(root.querySelector(".telas")!);
  choose(0);
}

showDownload();
demoTabs();
