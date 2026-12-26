import type { Appearance } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { bridge } from "../../bridge";
import { randomAppearance } from "../../customize/options";
import { localize, t } from "../../i18n";
import { Logo } from "../../theme/logo";
import { Stage } from "./stage";

/**
 * A moldura da tela inicial (spec 9, #40): o logo, os avisos, o palco com a personagem à esquerda, a coluna da direita e o
 * rodapé (diagnóstico e versão). A tela inicial passa o palco que já tem; as telas de hospedar e entrar deixam a moldura ler
 * a aparência do perfil.
 */
export function LauncherFrame(props: {
  children: ComponentChildren;
  stage?: { appearance: Appearance; name: string | null };
  /** O que fica à esquerda no lugar do palco (#126); ocupa mais largura que ele. */
  side?: ComponentChildren;
  flash?: string | null;
  /** Os modais da página, fora da coluna. */
  after?: ComponentChildren;
}) {
  const [own, setOwn] = useState<Appearance | null>(null);
  const [fallback] = useState(() => randomAppearance());
  useEffect(() => {
    if (props.stage || props.side) return;
    bridge.appearance.get().then(
      (look) => setOwn(look),
      () => setOwn(null),
    );
  }, []);
  const stage = props.stage ?? { appearance: own ?? fallback, name: null };
  return (
    <main class="launcher">
      <header class="launcher-head">
        <h1>
          <Logo size={48} />
        </h1>
      </header>
      <div class="launcher-avisos">
        {props.flash && (
          <p class="launcher-aviso" role="alert">
            {localize(props.flash)}
          </p>
        )}
      </div>
      <div class={`launcher-corpo${props.side ? " com-previa" : ""}`}>
        {props.side ?? <Stage appearance={stage.appearance} name={stage.name} />}
        <div class="launcher-lado">{props.children}</div>
      </div>
      <footer class="launcher-rodape">
        <button type="button" class="launcher-link" onClick={() => void bridge.diagnostic.export()}>
          {t("launcher.export")}
        </button>
        <span class="launcher-versao">v{__APP_VERSION__}</span>
      </footer>
      {props.after}
    </main>
  );
}
