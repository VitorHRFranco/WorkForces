import { Minis, StackButton, StackRow } from "./corner-stack";
import { officeItems, type OfficeItem } from "./menu-state";

const DESK_HINT = {
  open: "Quem chega perto vê o terminal dos seus agentes. Clique para fechar.",
  closed: "Ninguém vê o terminal dos seus agentes. Clique para abrir.",
};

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
}) {
  const { desk } = props;
  const choose = (action: () => void) => () => {
    props.onClose();
    action();
  };

  const mini = (item: OfficeItem, index: number) => {
    const common = { mini: true, paper: "escuro" as const, class: `wf-d${index}` };
    switch (item) {
      case "convite":
        return <StackButton key={item} {...common} icon="convite" label="Gerar convite" onClick={choose(props.onInvite)} />;
      case "computadores":
        return <StackButton key={item} {...common} icon="computadores" label="Computadores" onClick={choose(props.onComputers)} />;
      case "mesa":
        return (
          <StackButton
            key={item}
            {...common}
            class={`${common.class}${desk?.closed ? " is-fechada" : ""}`}
            icon="mesa"
            label={desk?.closed ? "Mesa: fechada" : "Mesa: aberta"}
            hint={desk?.closed ? DESK_HINT.closed : DESK_HINT.open}
            onClick={props.onToggleDesk}
          />
        );
      case "creditos":
        return <StackButton key={item} {...common} icon="creditos" label="Créditos" onClick={choose(props.onCredits)} />;
      case "sair":
        return <StackButton key={item} {...common} icon="sair" label="Sair" onClick={choose(props.onLeave)} />;
    }
  };

  return (
    <StackRow>
      {props.open && <Minis label="Escritório">{officeItems({ isAdmin: props.isAdmin, desk }).map(mini)}</Minis>}
      <StackButton paper="azul" icon="escritorio" label="Escritório" open={props.open} onClick={props.onToggle} />
    </StackRow>
  );
}
