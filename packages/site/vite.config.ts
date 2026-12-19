import { cpSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { BASE, renderPage } from "./src/page.ts";
import { SAMPLE_RELEASE } from "./src/release-sample.ts";
import { fetchRelease, type SiteRelease } from "./src/release.ts";
import { en } from "./src/text/en.ts";
import { ptBR } from "./src/text/pt-BR.ts";

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** Os dois index.html são só a entrada do Vite: o conteúdo vem do molde, com os textos de cada idioma. */
function pages(release: SiteRelease): Plugin {
  return {
    name: "wf-pages",
    transformIndexHtml: { order: "pre", handler: (_html, { path }) => renderPage(path.includes("/pt/") ? ptBR : en, release) },
  };
}

export default defineConfig(async ({ mode }) => {
  // As fontes (com as licenças), o logo e o banner são os do app e do README: uma origem só.
  for (const dir of ["fonts", "brand"]) cpSync(at(`../client/public/${dir}`), at(`public/${dir}`), { recursive: true });
  cpSync(at("../../docs/media/banner.webp"), at("public/brand/banner.webp"));
  return {
    base: BASE,
    // Só o `build:pages` consulta o último release; o `build` comum não usa a rede.
    plugins: [pages(mode === "pages" ? await fetchRelease(process.env.GITHUB_TOKEN) : SAMPLE_RELEASE)],
    build: { rolldownOptions: { input: [at("index.html"), at("pt/index.html")] } },
  };
});
