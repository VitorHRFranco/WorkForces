import type { FileId, SiteRelease } from "./release.ts";
import { SCENES, type Scene, type SiteText } from "./text/type.ts";

export const BASE = "/WorkForces/";
const ORIGIN = "https://vitorhrfranco.github.io";
const GITHUB = "https://github.com/VitorHRFranco/WorkForces";
const SERVERS: FileId[] = ["server-windows", "server-linux", "server-linux-arm64"];
const PAPER: Record<Scene, string> = { join: "azul", customize: "rosa", "call-agent": "amarelo", "my-agents": "laranja", rename: "roxo", "watch-colleague": "verde", chat: "neutro" };

const path = (lang: SiteText["lang"]): string => (lang === "en" ? BASE : `${BASE}pt/`);
const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const rich = (text: string): string => escape(text).replace(/`([^`]+)`/g, (_match, code: string) => `<code${code.length < 14 ? ' class="curto"' : ""}>${code}</code>`);
const paragraphs = (texts: string[]): string => texts.map((text) => `<p>${rich(text)}</p>`).join("");
const megabytes = (bytes: number): string => `${Math.round(bytes / 1024 / 1024)} MB`;

function head(t: SiteText): string {
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(t.title)}</title>
<meta name="description" content="${escape(t.description)}">
<meta name="theme-color" content="#1b1e1f">
<link rel="canonical" href="${ORIGIN}${path(t.lang)}">
<link rel="alternate" hreflang="en" href="${ORIGIN}${path("en")}">
<link rel="alternate" hreflang="pt-BR" href="${ORIGIN}${path("pt-BR")}">
<link rel="alternate" hreflang="x-default" href="${ORIGIN}${path("en")}">
<meta property="og:type" content="website">
<meta property="og:title" content="${escape(t.title)}">
<meta property="og:description" content="${escape(t.description)}">
<meta property="og:url" content="${ORIGIN}${path(t.lang)}">
<meta property="og:site_name" content="WorkForces">
<meta property="og:locale" content="${t.lang === "en" ? "en_US" : "pt_BR"}">
<meta property="og:image" content="${ORIGIN}${BASE}media/preview.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="WorkForces">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="/brand/logo.svg">
<link rel="preload" as="font" type="font/woff2" href="/fonts/fredoka-600.woff2" crossorigin>`;
}

/** O botão principal. Sai pronto para Windows; o main.ts troca para o sistema de quem visita. */
function downloads(t: SiteText, { version, files }: SiteRelease): string {
  const windows = files.windows!;
  const linux = files.linux!;
  const button = (platform: string, href: string, label: string, note: string): string =>
    `<a class="wf-postit wf-p-amarelo baixar" data-platform="${platform}" href="${href}"${platform === "windows" ? "" : " hidden"}><span class="wf-postit-face"><strong>${escape(label)}</strong><span class="wf-mao">${escape(note)}</span></span></a>`;
  return `<div>
${button("windows", windows.url, t.download.windows, t.download.version(version, megabytes(windows.size)))}
${button("linux", linux.url, t.download.linux, t.download.version(version, megabytes(linux.size)))}
${button("other", "#install", t.download.other, t.download.otherNote)}
<p class="wf-mao outros"><a data-also="windows" href="${windows.url}" hidden>${escape(t.download.alsoWindows)}</a> <a data-also="linux" href="${linux.url}">${escape(t.download.alsoLinux)}</a> <a href="#install">${escape(t.download.all)}</a></p>
</div>`;
}

/** Sem JavaScript, as cenas aparecem uma embaixo da outra; o main.ts as transforma em abas. */
function demos(t: SiteText): string {
  const tabs = SCENES.map(
    (scene) => `<button type="button" role="tab" class="wf-postit wf-p-${PAPER[scene]}" id="tab-${scene}" aria-controls="demo-${scene}"><span class="wf-postit-face">${escape(t.demos.scenes[scene].tab)}</span></button>`,
  );
  const panels = SCENES.map((scene) => {
    const { tab, text } = t.demos.scenes[scene];
    return `<div class="tela" id="demo-${scene}">
<h3>${escape(tab)}</h3>
<video src="/media/${scene}.mp4" poster="/media/${scene}.webp" width="1280" height="720" preload="none" muted loop playsinline controls aria-label="${escape(tab)}"></video>
<p>${rich(text)}</p>
</div>`;
  });
  return `<div class="demos">
<div class="abas" role="tablist" aria-orientation="vertical" aria-labelledby="demos-title">
${tabs.join("\n")}
</div>
<div class="telas">
${panels.join("\n")}
</div>
</div>`;
}

/** O nome de um pacote com o link e o tamanho, ou nada se o release não o traz. */
function fileLink(t: SiteText, release: SiteRelease, id: FileId): string {
  const file = release.files[id];
  return file ? `<a href="${file.url}">${escape(t.install.files[id])}</a> <span>${megabytes(file.size)}</span>` : "";
}

export function renderPage(t: SiteText, release: SiteRelease): string {
  const servers = SERVERS.map((id) => fileLink(t, release, id)).filter(Boolean);
  return `<!doctype html>
<html lang="${t.lang}">
<head>
${head(t)}
<script type="module" src="/src/main.ts"></script>
</head>
<body>
<header class="topo">
<nav class="etiqueta" aria-label="${escape(t.nav.label)}"><a href="#demos">${escape(t.nav.demos)}</a> <a href="#how">${escape(t.nav.how)}</a> <a href="#host">${escape(t.nav.host)}</a> <a href="#install">${escape(t.nav.install)}</a> <a href="#questions">${escape(t.nav.questions)}</a></nav>
<a class="etiqueta" href="${path(t.other.lang)}" hreflang="${t.other.lang}" lang="${t.other.lang}">${escape(t.other.label)}</a>
</header>
<main>
<div class="cena"><img src="/media/office.webp" width="1600" height="640" alt="${escape(t.hero.imageAlt)}" fetchpriority="high"></div>
<div class="faixa inicio">
<div>
<p class="marca wf-titulo"><img src="/brand/logo.svg" width="72" height="72" alt=""> WorkForces</p>
<h1>${escape(t.hero.title)}</h1>
<p class="chamada">${escape(t.hero.lead)}</p>
</div>
${downloads(t, release)}
</div>
<section class="faixa" id="demos">
<h2 id="demos-title">${escape(t.demos.title)}</h2>
${demos(t)}
</section>
<section class="faixa passeio">
<div><h2>${escape(t.tour.title)}</h2><p>${rich(t.tour.text)}</p></div>
<video src="/media/tour.mp4" poster="/media/tour.webp" width="1920" height="1080" preload="none" controls playsinline aria-label="${escape(t.tour.title)}"></video>
</section>
<section class="faixa" id="how">
<h2>${escape(t.how.title)}</h2>
<div class="pares">
${t.how.items.map((item) => `<div><h3>${escape(item.title)}</h3><p>${rich(item.text)}</p></div>`).join("\n")}
</div>
</section>
<section class="faixa" id="host">
<h2>${escape(t.host.title)}</h2>
<div class="pares">
${t.host.ways.map((way) => `<div><h3>${escape(way.title)}</h3>${paragraphs(way.text)}</div>`).join("\n")}
</div>
</section>
<section class="faixa" id="install">
<h2>${escape(t.install.title)}</h2>
<div class="colunas">
<div><h3 class="arquivo">${fileLink(t, release, "windows")}</h3>${paragraphs(t.install.windows)}</div>
<div><h3 class="arquivo">${fileLink(t, release, "linux")}</h3>${paragraphs(t.install.linux)}</div>
<div><h3>${escape(t.install.ai.title)}</h3>${paragraphs(t.install.ai.text)}</div>
</div>
<ul class="servidores">
${servers.map((link) => `<li class="arquivo">${link}</li>`).join("\n")}
</ul>
</section>
<section class="faixa" id="questions">
<h2>${escape(t.questions.title)}</h2>
<div class="perguntas">
${t.questions.items.map((item) => `<details><summary>${escape(item.q)}</summary><p>${rich(item.a)}</p></details>`).join("\n")}
</div>
</section>
</main>
<footer>
<div class="faixa"><a href="${GITHUB}">${escape(t.footer.source)}</a> <a href="${GITHUB}/blob/main/LICENSE">${escape(t.footer.license)}</a> <a href="${GITHUB}/blob/main/assets/CREDITS.md">${escape(t.footer.art)}</a> <span>${escape(t.footer.fonts)}</span></div>
</footer>
</body>
</html>
`;
}
