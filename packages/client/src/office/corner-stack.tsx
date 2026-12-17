import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { uiSound } from "../audio/ui-sound";
import { Icon } from "../theme/icon";
import type { IconName } from "../theme/icons";
import { PostIt } from "../theme/postit";
import type { Paper } from "../theme/postit-class";
import { t } from "../i18n";

/** Quanto dura a volta do giro (a transição do post-it, com folga). */
const SETTLE_MS = 460;

/**
 * Um botão da pilha do canto (spec 8): post-it grande (ou mini) com o símbolo, e o nome num balão ao passar o mouse ou focar.
 * O balão é só visual (`aria-hidden`); o nome acessível é o `label`. `hint` fica para a dica nativa que diz algo a mais
 * (a Mesa). `open` marca o botão de um menu aberto: borda branca e `aria-expanded`, sem `aria-pressed`.
 * `missing`: o que o botão chama não existe aqui (uma IA não instalada, #9): fica cinza, com este texto no balão, e segue clicável.
 */
export function StackButton({
  paper,
  icon,
  label,
  mini = false,
  open,
  pressed,
  hint = null,
  disabled,
  missing,
  class: extra,
  onClick,
  children,
}: {
  paper: Paper;
  icon?: IconName;
  label: string;
  mini?: boolean;
  open?: boolean;
  pressed?: boolean;
  hint?: string | null;
  disabled?: boolean;
  missing?: string | undefined;
  class?: string;
  onClick?: (event: MouseEvent) => void;
  children?: ComponentChildren;
}) {
  // Ao sair de uso, o post-it volta do giro (#81); até ele parar, o balão com o nome não aparece (sairia torto).
  const inUse = open === true || pressed === true;
  const wasInUse = useRef(inUse);
  const [settling, setSettling] = useState(false);
  // No render em que sai de uso a ref ainda diz "em uso": a classe entra já nesse quadro, antes do efeito.
  useEffect(() => {
    const left = wasInUse.current && !inUse;
    wasInUse.current = inUse;
    if (inUse) setSettling(false);
    if (!left || mini) return;
    setSettling(true);
    const timer = setTimeout(() => setSettling(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [inUse, mini]);
  const classes = [mini ? "wf-mini-btn" : "wf-stack-btn", open ? "is-chosen" : "", settling || (wasInUse.current && !inUse && !mini) ? "is-settling" : "", missing !== undefined ? "is-missing" : "", extra ?? ""].filter(Boolean).join(" ");
  const handleClick = onClick
    ? (event: MouseEvent) => {
        if (open !== undefined) uiSound.play(open ? "close" : "open");
        onClick(event);
      }
    : undefined;
  return (
    <PostIt
      paper={paper}
      size={mini ? "pequeno" : "grande"}
      class={classes}
      label={label}
      hint={hint}
      chosen={pressed}
      disabled={disabled}
      onClick={handleClick}
      {...(open === undefined ? {} : { "aria-expanded": open })}
      {...(missing === undefined ? {} : { "aria-description": missing })}
    >
      {children ?? (icon && <Icon name={icon} size={mini ? 24 : 30} />)}
      <span class="wf-balao" aria-hidden="true">
        {missing ?? label}
      </span>
    </PostIt>
  );
}

/** Uma linha da pilha: os minis abertos à esquerda e o botão grande à direita. */
export function StackRow({ children }: { children: ComponentChildren }) {
  return <div class="corner-row">{children}</div>;
}

/** Os minis de um menu aberto, numa fileira à esquerda do botão. */
export function Minis({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="corner-minis" role="group" aria-label={label}>
      {children}
    </div>
  );
}

/** A pilha de post-its do canto inferior direito do escritório (spec 8), de cima para baixo. */
export function CornerStack(props: {
  right: number;
  ownOpen: boolean;
  onToggleOwn: () => void;
  onCustomize: () => void;
  agentMenu: ComponentChildren;
  officeMenu: ComponentChildren;
}) {
  return (
    <div class="corner-stack" style={{ right: `${props.right}px` }}>
      <StackRow>
        <StackButton
          paper="laranja"
          icon="terminal"
          label={t("office.myAgents")}
          pressed={props.ownOpen}
          onClick={() => {
            uiSound.play(props.ownOpen ? "close" : "open");
            props.onToggleOwn();
          }}
        />
      </StackRow>
      {props.agentMenu}
      <StackRow>
        <StackButton
          paper="rosa"
          icon="camisa"
          label={t("office.customize")}
          onClick={() => {
            uiSound.play("open");
            props.onCustomize();
          }}
        />
      </StackRow>
      {props.officeMenu}
    </div>
  );
}
