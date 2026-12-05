import { Minis, StackButton, StackRow } from "./corner-stack";
import { officeItems, type OfficeItem } from "./menu-state";
import { chooseLanguage, lang, t } from "../i18n";

/**
 * "Escritório" na pilha do canto (spec 8): o post-it azul abre os minis escuros. Escolher um mini fecha o menu, menos a Mesa,
 * que alterna e deixa o menu aberto. "Sair" volta à tela inicial sem sair da conta.
 */
export function OfficeMenu(props: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  isAdmin: boolean;
  desk: { closed: boolean } | null;
  onInvite: () => void;
  onComputers: () => void;
  onToggleDesk: () => void;
  onCredits: () => void;
  onLeave: () => void;
  /** A escolha veio do teclado (Enter ou Espaço num mini): o foco volta ao "Escritório" quando o modal fechar. */
  onKeyboardChoice?: () => void;
}) {
  const { desk } = props;
  // O mini some junto com o menu: quem abriu um modal pelo teclado precisa saber para onde o foco volta.
  const choose = (action: () => void) => (event: MouseEvent) => {
    if (event.detail === 0) props.onKeyboardChoice?.();
    props.onClose();
    action();
  };

  const mini = (item: OfficeItem, index: number) => {
    const common = { mini: true, paper: "escuro" as const, class: `wf-d${index}` };
    switch (item) {
      case "convite":
        return <StackButton key={item} {...common} icon="convite" label={t("office.invite")} onClick={choose(props.onInvite)} />;
      case "computadores":
        return <StackButton key={item} {...common} icon="computadores" label={t("office.computers")} onClick={choose(props.onComputers)} />;
      case "mesa":
        return (
          <StackButton
            key={item}
            {...common}
            class={`${common.class}${desk?.closed ? " is-fechada" : ""}`}
            icon="mesa"
            label={desk?.closed ? t("office.deskClosed") : t("office.deskOpen")}
            hint={desk?.closed ? t("office.deskClosedHint") : t("office.deskOpenHint")}
            onClick={props.onToggleDesk}
          />
        );
      case "idioma":
        // Alterna entre os dois idiomas e deixa o menu aberto, como a Mesa: o rótulo já mostra o novo.
        return (
          <StackButton
            key={item}
            {...common}
            icon="idioma"
            label={t("office.language")}
            hint={null}
            onClick={() => chooseLanguage(lang() === "en" ? "pt-BR" : "en")}
          />
        );
      case "creditos":
        return <StackButton key={item} {...common} icon="creditos" label={t("office.credits")} onClick={choose(props.onCredits)} />;
      case "sair":
        return <StackButton key={item} {...common} icon="sair" label={t("office.leave")} onClick={choose(props.onLeave)} />;
    }
  };

  return (
    <StackRow>
      {props.open && <Minis label={t("office.menu")}>{officeItems({ isAdmin: props.isAdmin, desk }).map(mini)}</Minis>}
      <StackButton paper="azul" icon="escritorio" label={t("office.menu")} open={props.open} onClick={props.onToggle} />
    </StackRow>
  );
}
