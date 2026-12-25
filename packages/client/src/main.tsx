import "@xterm/xterm/css/xterm.css";
import "./styles.css";
import "./theme/theme.css";
import "./theme/postit.css";
import type { AppRoute } from "@workforces/protocol";
import { render } from "preact";
import { App } from "./app";
import { bridge, hasBridge } from "./bridge";
import { setFlash } from "./flash";
import { bumpGeneration } from "./generation";
import { initLanguage, t } from "./i18n";
import { loadAnimations } from "./motion";
import { loadZoom } from "./game/zoom-pref";
import { navigate, routePath } from "./router";

const root = document.getElementById("app")!;

function go(route: AppRoute): void {
  if (route.page === "launcher" && route.notice) setFlash(route.notice);
  navigate(routePath(route), { replace: true });
  bumpGeneration();
}

/** O texto do erro com a pilha, quando há; nunca lança. */
function describeError(value: unknown): string {
  try {
    if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
    return String(value);
  } catch {
    return "erro sem descrição";
  }
}

/** Os erros sem tratamento da página vão para o log do app. */
function reportErrors(): void {
  window.addEventListener("error", (event) => {
    const detail = event.error != null ? describeError(event.error) : `${event.message} (${event.filename}:${event.lineno}:${event.colno})`;
    bridge.log.error(`erro na página: ${detail}`);
  });
  window.addEventListener("unhandledrejection", (event) => {
    bridge.log.error(`promessa rejeitada sem tratamento na página: ${describeError(event.reason)}`);
  });
}

if (!hasBridge()) {
  render(
    <main class="office-fora">
      <section class="modal is-ficha office-card">
        <p>Open the office through the WorkForces app.</p>
      </section>
    </main>,
    root,
  );
} else {
  reportErrors();
  bridge.onRoute(go);
  // O idioma vem antes de tudo: nenhuma tela (nem o aviso de erro da subida) aparece num idioma e muda em seguida.
  void Promise.all([initLanguage(bridge.language), loadAnimations(), loadZoom()])
    .then(() => bridge.startup())
    .catch((): AppRoute => ({ page: "launcher", notice: t("common.officesUnreadable") }))
    .then((route) => {
      go(route);
      render(<App />, root);
    });
}
