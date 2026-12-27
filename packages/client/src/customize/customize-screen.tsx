import { type MessageKey, appearanceKey, BEARDS, BROWS, DEFAULT_ROBOT_STYLE, DESK_COLORS, DESK_PLANTS, DESK_TOYS, FEET, GLASSES, HATS, LAPTOP_COLORS, ROBOT_ACCESSORIES, ROBOT_COLORS, RenameRequest, TOPS, type Appearance, type DeskStyle, type RobotStyle } from "@workforces/protocol";
import { Fragment } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { CharacterPreview } from "./character-preview";
import { DEFAULT_DESK_STYLE, deskChoiceLabel, randomDeskStyle } from "./desk-options";
import { DeskPreview } from "./desk-preview";
import { ROBOT_COLOR_SWATCHES, randomRobotStyle, robotAccessoryLabel, robotColorLabel } from "./robot-options";
import { RobotPreview } from "./robot-preview";
import { t } from "../i18n";
import { HAIR_GROUPS, bodyLabel, festive, hairGroupOf, isFestive, legsFor, pieceLabel, plain, randomAppearance, withBody, withHat, withPiece, type HairGroup } from "./options";
import { isWearing, outfitLabel, outfitsFor, undress, wearOutfit, type OutfitGroup } from "./outfits";
import { settle } from "./pace";
import { PieceGrid } from "./piece-grid";
import { saveMessage, saveProfile, type ProfileInput, type SaveResult } from "./save";
import { SwatchRow, hexOf } from "./swatch-row";
import { Tabs } from "./tabs";

export interface CustomizeScreenProps {
  mode: "first" | "edit";
  initial: Appearance;
  /** O estilo da mesa do perfil (#63); null (ou ausente) se a pessoa nunca escolheu. */
  initialDeskStyle?: DeskStyle | null;
  /** O estilo do robô do perfil (#75); null (ou ausente) se a pessoa nunca escolheu. */
  initialRobotStyle?: RobotStyle | null;
  /** O nome do perfil ("" se ainda não há). */
  initialName: string;
  /** O nome da conta no escritório aberto: o que continua valendo ali se o novo for de outra pessoa. */
  officeName?: string;
  /** Manda ao escritório aberto (a aparência e o nome); null fora de um escritório. */
  putOffice: ((input: ProfileInput) => Promise<void>) | null;
  onDone(): void;
  /** Avisa quando um salvar começa (true) e termina (false): o modal não fecha no meio. */
  onBusyChange?(busy: boolean): void;
}

type Aba = "corpo" | "cabelo" | "rosto" | "roupa" | "extras" | "outfits" | "mesa" | "robo";
type Roupa = "cima" | "baixo" | "pes";
type Extra = "chapeu" | "oculos" | "cardiga" | "suspensorio" | "gravata";
/** As partes de uma categoria: os grupos de penteado, os modelos, os festivos, a cor e os tipos de outfit. */
type Parte = HairGroup | "model" | "festive" | "color" | "work" | "casual";

const ABAS: { id: Aba; label: MessageKey; paper: "amarelo" | "rosa" | "azul" | "verde" | "laranja" }[] = [
  { id: "corpo", label: "cz.tab.corpo", paper: "amarelo" },
  { id: "cabelo", label: "cz.tab.cabelo", paper: "rosa" },
  { id: "rosto", label: "cz.tab.rosto", paper: "azul" },
  { id: "roupa", label: "cz.tab.roupa", paper: "verde" },
  { id: "extras", label: "cz.tab.extras", paper: "laranja" },
  { id: "outfits", label: "cz.tab.outfits", paper: "rosa" },
  { id: "mesa", label: "cz.tab.desk", paper: "laranja" },
  { id: "robo", label: "customize.robot", paper: "verde" },
];
const ROUPAS: { id: Roupa; label: MessageKey; paper: "verde" }[] = [
  { id: "cima", label: "cz.outfit.cima", paper: "verde" },
  { id: "baixo", label: "cz.outfit.baixo", paper: "verde" },
  { id: "pes", label: "cz.outfit.pes", paper: "verde" },
];
const EXTRAS: { id: Extra; label: MessageKey; paper: "laranja" }[] = [
  { id: "chapeu", label: "cz.extra.chapeu", paper: "laranja" },
  { id: "oculos", label: "cz.extra.oculos", paper: "laranja" },
  { id: "cardiga", label: "cz.extra.cardiga", paper: "laranja" },
  { id: "suspensorio", label: "cz.extra.suspensorio", paper: "laranja" },
  { id: "gravata", label: "cz.extra.gravata", paper: "laranja" },
];
const OPTIONAL = { cardiga: ["cardigan", "cz.extra.cardiga"], suspensorio: ["suspenders", "cz.extra.suspensorio"], gravata: ["bowtie", "cz.extra.gravata"] } as const;

const HAIR_PARTS: { id: HairGroup; label: MessageKey }[] = [
  { id: "short", label: "cz.hair.short" },
  { id: "medium", label: "cz.hair.medium" },
  { id: "long", label: "cz.hair.long" },
  { id: "tied", label: "cz.hair.tied" },
];
const FESTIVE_OUTFITS: { group: OutfitGroup; title: MessageKey }[] = [
  { group: "christmas", title: "cz.outfits.christmas" },
  { group: "halloween", title: "cz.outfits.halloween" },
  { group: "junina", title: "cz.outfits.junina" },
];

/** As miniaturas seguem o personagem só depois de tanto tempo parado: arrastar a "Outra cor" remontaria todas a cada passo. */
const THUMBS_SETTLE_MS = 250;

/** Os itens das abas com o nome no idioma de agora. */
const translated = <T extends { label: MessageKey }>(items: T[]): (Omit<T, "label"> & { label: string })[] => items.map((item) => ({ ...item, label: t(item.label) }));

const nameOf =
  (none: string) =>
  (value: string | null): string =>
    value === null ? none : pieceLabel(value);

/**
 * A tela "Personalizar": prévia andando, as escolhas de cada parte, "Aleatório", "Pronto" e (fora da primeira vez) "Cancelar".
 * Se o perfil não grava, a tela continua editável para tentar de novo (e, na primeira vez, deixa continuar assim mesmo).
 * Se o escritório recusou ou não respondeu, o personagem já está no perfil: a tela trava com o aviso, e a saída é o "Fechar" do modal.
 */
export function CustomizeScreen({ mode, initial, initialDeskStyle = null, initialRobotStyle = null, initialName, officeName, putOffice, onDone, onBusyChange }: CustomizeScreenProps) {
  const [look, setLook] = useState<Appearance>(initial);
  const [deskStyle, setDeskStyle] = useState<DeskStyle>(initialDeskStyle ?? DEFAULT_DESK_STYLE);
  /** Quem nunca escolheu só ganha um estilo se mexer na aba Mesa: salvar o personagem não inventa uma mesa. */
  const [deskTouched, setDeskTouched] = useState(false);
  const pickDesk = (patch: Partial<DeskStyle>) => {
    setDeskTouched(true);
    setDeskStyle((current) => ({ ...current, ...patch }));
  };
  const [robotStyle, setRobotStyle] = useState<RobotStyle>(initialRobotStyle ?? DEFAULT_ROBOT_STYLE);
  /** Quem nunca escolheu só ganha um estilo de robô se mexer na aba Robô: salvar o personagem não inventa um estilo. */
  const [robotTouched, setRobotTouched] = useState(false);
  const pickRobot = (patch: Partial<RobotStyle>) => {
    setRobotTouched(true);
    setRobotStyle((current) => ({ ...current, ...patch }));
  };
  const [name, setName] = useState(initialName);
  /** O nome como vai ser salvo (NFC), ou null se não segue a regra: o "Pronto" espera um nome válido. */
  const validName = (() => {
    const parsed = RenameRequest.safeParse({ name: name.trim() });
    return parsed.success ? parsed.data.name : null;
  })();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Exclude<SaveResult, "saved"> | null>(null);
  const set = (patch: Partial<Appearance>) => setLook((current) => ({ ...current, ...patch }));
  /** O escritório recusou, não respondeu ou tem o nome com outra pessoa: o salvar já aconteceu no perfil, não há mais o que editar. */
  const settled = result === "office-refused" || result === "office-unreachable" || result === "name-taken";
  // Um salvar que termina depois de a tela sair de cena não faz nada: o `onDone` dele fecharia o modal que estiver aberto agora.
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const save = async () => {
    // O aviso da tentativa anterior ("Não consegui salvar") sai enquanto este salvar acontece (#21).
    setResult(null);
    setBusy(true);
    onBusyChange?.(true);
    if (validName === null) return;
    const saved = await saveProfile(
      {
        appearance: look,
        name: validName,
        ...(deskTouched || initialDeskStyle ? { deskStyle } : {}),
        ...(robotTouched || initialRobotStyle ? { robotStyle } : {}),
      },
      {
        setProfile: (appearance) => bridge.appearance.set(appearance),
        setName: (value) => bridge.name.set(value),
        setDeskStyle: (style) => bridge.deskStyle.set(style),
        setRobotStyle: (style) => bridge.robotStyle.set(style),
        putOffice,
      },
    );
    if (!mounted.current) return;
    setBusy(false);
    onBusyChange?.(false);
    if (saved === "saved") onDone();
    else setResult(saved);
  };

  // Uma troca isolada (clicar numa amostra, "Aleatório") chega às miniaturas na hora; numa rajada, só a última, quando para.
  const [thumbLook, setThumbLook] = useState<Appearance>(initial);
  const thumbPace = useMemo(() => settle<Appearance>(setThumbLook, THUMBS_SETTLE_MS), []);
  useEffect(() => thumbPace.push(look), [appearanceKey(look)]);
  useEffect(() => () => thumbPace.cancel(), []);

  const [aba, setAba] = useState<Aba>("corpo");
  const [roupa, setRoupa] = useState<Roupa>("cima");
  const [extra, setExtra] = useState<Extra>("chapeu");
  /** A parte aberta da categoria; null, a de onde está o que a pessoa usa. Escolher uma peça fica na parte aberta, e trocar de categoria volta para null. */
  const [parte, setParte] = useState<Parte | null>(null);
  const irPara = (change: () => void) => {
    change();
    setParte(null);
  };
  const paper = ABAS.find((item) => item.id === aba)!.paper;

  /** As sub-abas das partes de uma categoria e qual está aberta: a que a pessoa escolheu, se existir aqui, ou a inicial. */
  const partes = <P extends Parte>(label: string, items: { id: P; label: MessageKey; swatch?: string }[], start: P) => {
    const active = items.find((item) => item.id === parte)?.id ?? start;
    return { active, tabs: <Tabs label={label} items={translated(items.map((item) => ({ ...item, paper })))} active={active} onChange={setParte} size="sub" /> };
  };
  /** As partes de uma peça: "Modelo", "Festivos" (se a categoria tem algum) e "Cor" (se há peça para colorir). */
  const partesDaPeca = (label: string, piece: { worn: string | null; all: readonly string[]; swatch?: string }) =>
    partes<"model" | "festive" | "color">(
      label,
      [
        { id: "model", label: "cz.h.model" },
        ...(piece.all.some(isFestive) ? [{ id: "festive" as const, label: "cz.h.festive" as const }] : []),
        ...(piece.swatch ? [{ id: "color" as const, label: "cz.h.color" as const, swatch: piece.swatch }] : []),
      ],
      piece.worn !== null && isFestive(piece.worn) ? "festive" : "model",
    );

  /** O conteúdo de uma peça extra: o chapéu e os óculos têm modelos; o resto é com ou sem. */
  const extras = () => {
    if (extra === "chapeu") {
      const { hat } = look;
      const { active, tabs } = partesDaPeca(t("cz.extra.chapeu"), { worn: hat?.style ?? null, all: HATS, ...(hat ? { swatch: hexOf("clothing", hat.color) } : {}) });
      return (
        <>
          {tabs}
          {active === "color" && hat ? (
            <SwatchRow label={t("cz.extra.chapeu")} family="clothing" value={hat.color} onChange={(color) => set({ hat: { ...hat, color } })} />
          ) : (
            <PieceGrid
              look={thumbLook}
              kind="hat"
              options={[null, ...(active === "festive" ? festive(HATS) : plain(HATS))]}
              value={hat?.style ?? null}
              paper={paper}
              labelOf={nameOf(t("cz.noneM"))}
              onChange={(style) => {
                setParte(active);
                setLook((current) => withHat(current, style));
              }}
            />
          )}
        </>
      );
    }
    if (extra === "oculos") {
      const { glasses } = look;
      const { active, tabs } = partesDaPeca(t("cz.extra.oculos"), { worn: glasses?.style ?? null, all: GLASSES, ...(glasses ? { swatch: hexOf("metal", glasses.color) } : {}) });
      return (
        <>
          {tabs}
          {active === "color" && glasses ? (
            <SwatchRow label={t("cz.glassesColor")} family="metal" value={glasses.color} onChange={(color) => set({ glasses: { ...glasses, color } })} />
          ) : (
            <PieceGrid
              look={thumbLook}
              kind="glasses"
              options={[null, ...GLASSES]}
              value={glasses?.style ?? null}
              paper={paper}
              labelOf={nameOf(t("cz.noneM"))}
              onChange={(style) => set({ glasses: style ? { style: style as NonNullable<Appearance["glasses"]>["style"], color: glasses?.color ?? "Steel" } : null })}
            />
          )}
        </>
      );
    }
    const [slot, name] = OPTIONAL[extra];
    const color = look[slot];
    const { active, tabs } = partesDaPeca(t(name), { worn: null, all: [], ...(color !== null ? { swatch: hexOf("clothing", color) } : {}) });
    return (
      <>
        {tabs}
        {active === "color" && color !== null ? (
          <SwatchRow label={t(name)} family="clothing" value={color} onChange={(next) => set({ [slot]: next } as Partial<Appearance>)} />
        ) : (
          <PieceGrid
            look={thumbLook}
            kind={slot}
            options={[null, "com"]}
            value={color === null ? null : "com"}
            paper={paper}
            labelOf={(value) => (value === null ? t("cz.without") : t("cz.with"))}
            onChange={(value) => set({ [slot]: value === null ? null : (color ?? "Charcoal") } as Partial<Appearance>)}
          />
        )}
      </>
    );
  };

  const conteudo = () => {
    switch (aba) {
      case "mesa": {
        const row = <K extends "desk" | "laptop" | "plant" | "toy">(kind: K, title: MessageKey, values: readonly DeskStyle[K][]) => (
          <>
            <h3 class="cz-titulo">{t(title)}</h3>
            <div class="cz-pecas">
              {values.map((value) => (
                <PostIt
                  key={value}
                  paper={deskStyle[kind] === value ? paper : "neutro"}
                  size="pequeno"
                  class="cz-opcao"
                  label={t(deskChoiceLabel(kind, value))}
                  hint={null}
                  chosen={deskStyle[kind] === value}
                  onClick={() => pickDesk({ [kind]: value } as Partial<DeskStyle>)}
                >
                  {t(deskChoiceLabel(kind, value))}
                </PostIt>
              ))}
            </div>
          </>
        );
        return (
          <>
            {row("desk", "cz.desk.color", DESK_COLORS)}
            {row("laptop", "cz.desk.laptop", LAPTOP_COLORS)}
            {row("plant", "cz.desk.plant", DESK_PLANTS)}
            {row("toy", "cz.desk.toy", DESK_TOYS)}
          </>
        );
      }
      case "robo":
        return (
          <>
            <h3 class="cz-titulo">{t("cz.h.color")}</h3>
            <div class="cz-amostras">
              {ROBOT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  class="cz-amostra"
                  title={t(robotColorLabel(color))}
                  aria-label={t(robotColorLabel(color))}
                  aria-pressed={robotStyle.color === color}
                  style={{ background: ROBOT_COLOR_SWATCHES[color] }}
                  onClick={() => pickRobot({ color })}
                />
              ))}
            </div>
            <h3 class="cz-titulo">{t("cz.robot.accessory")}</h3>
            <div class="cz-pecas">
              {ROBOT_ACCESSORIES.map((accessory) => (
                <PostIt
                  key={accessory}
                  paper={robotStyle.accessory === accessory ? paper : "neutro"}
                  size="pequeno"
                  class="cz-opcao"
                  label={t(robotAccessoryLabel(accessory))}
                  hint={null}
                  chosen={robotStyle.accessory === accessory}
                  onClick={() => pickRobot({ accessory })}
                >
                  {t(robotAccessoryLabel(accessory))}
                </PostIt>
              ))}
            </div>
          </>
        );
      case "corpo":
        return (
          <>
            <h3 class="cz-titulo">{t("cz.h.body")}</h3>
            <div class="cz-pecas">
              {(["feminine", "masculine"] as const).map((body) => (
                <PostIt
                  key={body}
                  paper={look.body === body ? paper : "neutro"}
                  size="pequeno"
                  class="cz-opcao"
                  label={bodyLabel(body)}
                  hint={null}
                  chosen={look.body === body}
                  onClick={() => setLook((current) => withBody(current, body))}
                >
                  {bodyLabel(body)}
                </PostIt>
              ))}
            </div>
            <h3 class="cz-titulo">{t("cz.h.skinTone")}</h3>
            <SwatchRow label={t("cz.skin")} family="skin" value={look.skin} free={false} nameOf={(_name, index) => t("cz.skinTone", { n: index + 1 })} onChange={(skin) => set({ skin: skin as Appearance["skin"] })} />
          </>
        );
      case "cabelo": {
        const { active, tabs } = partes<HairGroup | "color">(t("cz.h.hairstyle"), [...HAIR_PARTS, { id: "color", label: "cz.h.color", swatch: hexOf("hair", look.hair.color) }], hairGroupOf(look.hair.style));
        return (
          <>
            {tabs}
            {active === "color" ? (
              <SwatchRow label={t("cz.hairColor")} family="hair" value={look.hair.color} onChange={(color) => set({ hair: { ...look.hair, color } })} />
            ) : (
              <PieceGrid look={thumbLook} kind="hair" options={HAIR_GROUPS[active]} value={look.hair.style} paper={paper} labelOf={nameOf("")} onChange={(style) => style && set({ hair: { ...look.hair, style: style as Appearance["hair"]["style"] } })} />
            )}
          </>
        );
      }
      case "rosto": {
        const { active, tabs } = partesDaPeca(t("cz.h.beard"), { worn: look.beard, all: BEARDS });
        return (
          <>
            <h3 class="cz-titulo">{t("cz.h.eyes")}</h3>
            <SwatchRow label={t("cz.eyeColor")} family="eyes" value={look.eyes} onChange={(eyes) => set({ eyes })} />
            <h3 class="cz-titulo">{t("cz.h.brows")}</h3>
            <PieceGrid look={thumbLook} kind="brows" options={[null, ...BROWS]} value={look.brows} paper={paper} labelOf={nameOf(t("cz.noneF"))} onChange={(brows) => set({ brows: brows as Appearance["brows"] })} />
            <h3 class="cz-titulo">{t("cz.h.beard")}</h3>
            {look.body === "masculine" ? (
              <>
                {tabs}
                <PieceGrid
                  look={thumbLook}
                  kind="beard"
                  options={[null, ...(active === "festive" ? festive(BEARDS) : plain(BEARDS))]}
                  value={look.beard}
                  paper={paper}
                  labelOf={nameOf(t("cz.noneM"))}
                  onChange={(beard) => {
                    setParte(active);
                    set({ beard: beard as Appearance["beard"] });
                  }}
                />
              </>
            ) : (
              <p class="cz-nota">{t("cz.onlyMasculine")}</p>
            )}
          </>
        );
      }
      case "roupa": {
        const slot = roupa === "cima" ? "top" : roupa === "baixo" ? "legs" : "feet";
        const options: readonly string[] = roupa === "cima" ? TOPS : roupa === "baixo" ? legsFor(look.body) : FEET;
        const label = roupa === "cima" ? t("cz.color.top") : roupa === "baixo" ? t("cz.color.bottom") : t("cz.color.feet");
        const { style, color } = look[slot];
        const { active, tabs } = partesDaPeca(label, { worn: style, all: options, swatch: hexOf("clothing", color) });
        return (
          <>
            <Tabs label={t("cz.outfitPart")} items={translated(ROUPAS)} active={roupa} onChange={(id) => irPara(() => setRoupa(id))} size="sub" />
            {tabs}
            {active === "color" ? (
              <SwatchRow label={label} family="clothing" value={color} onChange={(next) => set({ [slot]: { style, color: next } } as Partial<Appearance>)} />
            ) : (
              <PieceGrid
                look={thumbLook}
                kind={slot}
                options={active === "festive" ? festive(options) : plain(options)}
                value={style}
                paper={paper}
                labelOf={nameOf("")}
                onChange={(next) => next && setLook((current) => withPiece(current, slot, next))}
              />
            )}
          </>
        );
      }
      case "extras":
        return (
          <>
            <Tabs label={t("cz.extraPiece")} items={translated(EXTRAS)} active={extra} onChange={(id) => irPara(() => setExtra(id))} size="sub" />
            {extras()}
          </>
        );
      case "outfits": {
        const wearable = outfitsFor(look.body);
        const worn = wearable.find((outfit) => isWearing(look, outfit, initial));
        const start = !worn || worn.group === "work" ? "work" : worn.group === "casual" ? "casual" : "festive";
        const { active, tabs } = partes<"work" | "casual" | "festive">(
          t("cz.tab.outfits"),
          [
            { id: "work", label: "cz.outfits.work" },
            { id: "casual", label: "cz.outfits.casual" },
            { id: "festive", label: "cz.outfits.festive" },
          ],
          start,
        );
        // null é o "Como eu estava".
        const dress = (person: Appearance, id: string | null): Appearance => {
          const outfit = wearable.find((one) => one.id === id);
          return outfit ? wearOutfit(person, outfit, initial) : undress(person, initial);
        };
        const now = worn ? worn.id : appearanceKey(undress(look, initial)) === appearanceKey(look) ? null : undefined;
        const grid = (options: (string | null)[]) => (
          <PieceGrid
            kind="outfit"
            variantOf={(id) => dress(thumbLook, id)}
            options={options}
            value={now}
            paper={paper}
            labelOf={(id) => (id === null ? t("cz.outfits.before") : outfitLabel(id))}
            onChange={(id) => {
              setParte(active);
              setLook((current) => dress(current, id));
            }}
          />
        );
        const idsOf = (group: OutfitGroup) => wearable.filter((outfit) => outfit.group === group).map((outfit) => outfit.id);
        return (
          <>
            {tabs}
            <p class="cz-nota">{t("cz.outfits.note")}</p>
            {active === "festive" ? (
              <>
                {grid([null])}
                {FESTIVE_OUTFITS.map(({ group, title }) => (
                  <Fragment key={group}>
                    <h3 class="cz-titulo">{t(title)}</h3>
                    {grid(idsOf(group))}
                  </Fragment>
                ))}
              </>
            ) : (
              grid([null, ...idsOf(active)])
            )}
          </>
        );
      }
    }
  };

  return (
    <div class={`customize customize-${mode}`}>
      <div class="cz-esquerda">
        {mode === "first" ? (
          <>
            <h1 class="wf-titulo">{t("cz.firstTitle")}</h1>
            <p class="cz-frase">{t("cz.firstLine")}</p>
          </>
        ) : (
          <p class="cz-frase">{t("cz.editLine")}</p>
        )}
        <label class="cz-nome">
          {t("cz.name")}
          <small class="campo-regra">{t("join.nameRule")}</small>
          <input
            value={name}
            onInput={(event) => setName(event.currentTarget.value)}
            disabled={busy || settled}
            maxLength={32}
            autocomplete="nickname"
            autocapitalize="none"
            spellcheck={false}
            aria-invalid={name !== "" && validName === null}
          />
        </label>
        <div class="cz-palco">
          {aba === "mesa" ? <DeskPreview style={deskStyle} /> : aba === "robo" ? <RobotPreview style={robotStyle} /> : <CharacterPreview appearance={look} pose="palco" />}
        </div>
        <PostIt
          paper="roxo"
          size="grande"
          class="cz-aleatorio"
          label={t("cz.random")}
          hint={null}
          disabled={busy || settled}
          onClick={() => (aba === "mesa" ? pickDesk(randomDeskStyle()) : aba === "robo" ? pickRobot(randomRobotStyle()) : setLook(randomAppearance()))}
        >
          <Icon name="dado" size={24} />
          {t("cz.random")}
        </PostIt>
      </div>
      <div class="cz-direita">
        <Tabs label={t("cz.sections")} items={translated(ABAS)} active={aba} onChange={(id) => irPara(() => setAba(id))} />
        {/* Um <fieldset> desabilitado desabilita tudo o que está dentro: trava enquanto salva (o que vai ao perfil é o que está na tela) e depois do aviso do escritório. */}
        <fieldset class="cz-painel" disabled={settled || busy}>
          {conteudo()}
        </fieldset>
        {result && (
          <p class="customize-status" role="status">
            {saveMessage(result, { old: officeName ?? "" })}
            {mode === "first" && result === "invalid" && t("cz.firstInvalid")}
          </p>
        )}
        {!settled && (
          <div class="customize-actions">
            {mode === "edit" && (
              <PostIt paper="escuro-2" size="grande" class="cz-acao" label={t("common.cancel")} hint={null} disabled={busy} onClick={onDone}>
                {t("common.cancel")}
              </PostIt>
            )}
            {mode === "first" && result === "invalid" && (
              <PostIt paper="escuro-2" size="grande" class="cz-acao" label={t("cz.continueAnyway")} hint={null} disabled={busy} onClick={onDone}>
                {t("cz.continueAnyway")}
              </PostIt>
            )}
            <PostIt paper="amarelo" size="grande" class="cz-acao" label={t("cz.done")} hint={null} disabled={busy || validName === null} onClick={() => void save()}>
              <Icon name="check" size={22} />
              {t("cz.done")}
            </PostIt>
          </div>
        )}
      </div>
    </div>
  );
}
