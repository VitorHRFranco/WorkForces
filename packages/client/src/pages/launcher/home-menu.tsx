import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { Icon } from "../../theme/icon";
import type { IconName } from "../../theme/icons";
import { PostIt } from "../../theme/postit";
import type { Paper } from "../../theme/postit-class";
import type { LauncherMenu, MineNote } from "./launcher-menu";
import { t } from "../../i18n";

/** Um post-it do menu inicial: símbolo, título em Fredoka e uma linha em Patrick Hand. A rotação é fixa por posição. */
function MenuNote({
  paper,
  icon,
  title,
  line,
  label,
  wide = false,
  tilt,
  chosen,
  disabled,
  lineTitle,
  onClick,
}: {
  paper: Paper;
  icon: IconName;
  title: string;
  line?: string;
  label?: string;
  wide?: boolean;
  tilt: number;
  chosen?: boolean;
  disabled?: boolean;
  lineTitle?: string;
  onClick: () => void;
}) {
  return (
    <PostIt
      paper={paper}
      size="menu"
      class={wide ? "menu-note menu-wide" : "menu-note"}
      label={label ?? title}
      hint={lineTitle ?? null}
      chosen={chosen}
      disabled={disabled}
      style={{ "--tilt": `${tilt}deg` }}
      onClick={onClick}
    >
      <span class="menu-note-icon">
        <Icon name={icon} size={wide ? 30 : 28} />
      </span>
      <span class="menu-note-text">
        <span class="menu-note-title wf-titulo">{title}</span>
        {line && <span class="menu-note-line">{line}</span>}
      </span>
    </PostIt>
  );
}

const TILTS = [-1.5, 1, -0.5, 1.5];

/**
 * O menu de post-its da tela inicial (spec 9). Normal: Continuar (se houver para onde), Escritórios, Meu escritório (ou Criar
 * escritório) e Personalizar. Primeira vez: Entrar com convite, Já tenho conta, Criar escritório e Personalizar; os dois primeiros
 * abrem o formulário ali mesmo.
 */
export function HomeMenu(props: {
  menu: LauncherMenu;
  continueHost: string | null;
  /** O post-it do escritório deste computador: "Criar escritório" ou "Meu escritório" com o estado. */
  mine: MineNote;
  busy: boolean;
  onContinue: () => void;
  onOffices: () => void;
  onMine: () => void;
  onCustomize: () => void;
  onCreate: () => void;
  inviteForm: ComponentChildren;
  addressForm: ComponentChildren;
  /** Idioma e Créditos, no pé do menu nos dois estados. */
  extras: ComponentChildren;
}) {
  const [form, setForm] = useState<"convite" | "conta" | null>(null);
  const toggle = (which: "convite" | "conta") => setForm((current) => (current === which ? null : which));
  const mineOrCreate = (tilt: number) =>
    props.mine.kind === "criar" ? (
      <MenuNote paper="verde" icon="mais" title={t("launcher.create")} line={t("launcher.createLine")} tilt={tilt} onClick={props.onCreate} />
    ) : (
      <MenuNote paper="verde" icon="escritorio" title={t("launcher.mine")} line={props.mine.line} tilt={tilt} onClick={props.onMine} />
    );
  const customize = <MenuNote paper="rosa" icon="camisa" title={t("launcher.customize")} tilt={TILTS[3]!} onClick={props.onCustomize} />;

  if (props.menu.mode === "primeira") {
    return (
      <nav class="menu-inicial" aria-label={t("launcher.menu")}>
        <MenuNote
          paper="amarelo"
          icon="convite"
          title={t("launcher.joinInvite")}
          line={t("launcher.joinInviteLine")}
          wide
          tilt={TILTS[0]!}
          chosen={form === "convite"}
          onClick={() => toggle("convite")}
        />
        <div class="menu-grade">
          <MenuNote paper="azul" icon="conta" title={t("launcher.haveAccount")} tilt={TILTS[1]!} chosen={form === "conta"} onClick={() => toggle("conta")} />
          {mineOrCreate(TILTS[2]!)}
          {customize}
        </div>
        {form === "convite" && <div class="menu-form">{props.inviteForm}</div>}
        {form === "conta" && <div class="menu-form">{props.addressForm}</div>}
        {props.extras}
      </nav>
    );
  }

  const saved = props.menu.savedCount === 1 ? t("launcher.savedOne") : t("launcher.savedMany", { count: props.menu.savedCount });
  return (
    <nav class="menu-inicial" aria-label={t("launcher.menu")}>
      {props.continueHost !== null && (
        <MenuNote
          paper="amarelo"
          icon="play"
          title={t("launcher.continue")}
          line={props.continueHost}
          lineTitle={props.continueHost}
          label={t("launcher.continueAt", { host: props.continueHost })}
          wide
          tilt={TILTS[0]!}
          disabled={props.busy}
          onClick={props.onContinue}
        />
      )}
      <div class="menu-grade">
        <MenuNote paper="azul" icon="predio" title={t("launcher.offices")} line={saved} tilt={TILTS[1]!} onClick={props.onOffices} />
        {mineOrCreate(TILTS[2]!)}
        {customize}
      </div>
      {props.extras}
    </nav>
  );
}
