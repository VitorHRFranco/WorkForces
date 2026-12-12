import { type MessageKey, appearanceKey, BEARDS, BROWS, DEFAULT_ROBOT_STYLE, DESK_COLORS, DESK_PLANTS, FEET, GLASSES, HAIR_STYLES, LAPTOP_COLORS, LEGS, ROBOT_ACCESSORIES, ROBOT_COLORS, RenameRequest, TOPS, type Appearance, type DeskStyle, type RobotStyle, type SoundPrefs } from "@workforces/protocol";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { uiSound, type SoundFileRole } from "../audio/ui-sound";
import { bridge } from "../bridge";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { CharacterPreview } from "./character-preview";
import { DEFAULT_DESK_STYLE, deskChoiceLabel, randomDeskStyle } from "./desk-options";
import { DeskPreview } from "./desk-preview";
import { ROBOT_COLOR_SWATCHES, randomRobotStyle, robotAccessoryLabel, robotColorLabel } from "./robot-options";
import { RobotPreview } from "./robot-preview";
import { t } from "../i18n";
import { bodyLabel, pieceLabel, randomAppearance, withBody } from "./options";
import { settle } from "./pace";
import { PieceGrid } from "./piece-grid";
import { saveMessage, saveProfile, type ProfileInput, type SaveResult } from "./save";
import { SwatchRow } from "./swatch-row";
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

type Aba = "corpo" | "cabelo" | "rosto" | "roupa" | "extras" | "mesa" | "robo" | "preferencias";
type Roupa = "cima" | "baixo" | "pes";
type Extra = "oculos" | "cardiga" | "suspensorio" | "gravata";

const ABAS: { id: Aba; label: MessageKey; paper: "amarelo" | "rosa" | "azul" | "verde" | "laranja" }[] = [
  { id: "corpo", label: "cz.tab.corpo", paper: "amarelo" },
  { id: "cabelo", label: "cz.tab.cabelo", paper: "rosa" },
  { id: "rosto", label: "cz.tab.rosto", paper: "azul" },
  { id: "roupa", label: "cz.tab.roupa", paper: "verde" },
  { id: "extras", label: "cz.tab.extras", paper: "laranja" },
  { id: "mesa", label: "cz.tab.desk", paper: "laranja" },
  { id: "robo", label: "customize.robot", paper: "verde" },
  // Preferências deste computador (#72): valem na hora, sem o "Pronto".
  { id: "preferencias", label: "prefs.tab", paper: "azul" },
];
const ROUPAS: { id: Roupa; label: MessageKey; paper: "verde" }[] = [
  { id: "cima", label: "cz.outfit.cima", paper: "verde" },
  { id: "baixo", label: "cz.outfit.baixo", paper: "verde" },
  { id: "pes", label: "cz.outfit.pes", paper: "verde" },
];
const EXTRAS: { id: Extra; label: MessageKey; paper: "laranja" }[] = [
  { id: "oculos", label: "cz.extra.oculos", paper: "laranja" },
  { id: "cardiga", label: "cz.extra.cardiga", paper: "laranja" },
  { id: "suspensorio", label: "cz.extra.suspensorio", paper: "laranja" },
  { id: "gravata", label: "cz.extra.gravata", paper: "laranja" },
];
const OPTIONAL = { cardiga: ["cardigan", "cz.extra.cardiga"], suspensorio: ["suspenders", "cz.extra.suspensorio"], gravata: ["bowtie", "cz.extra.gravata"] } as const;
const DEFAULT_SOUNDS: SoundPrefs = { on: true, volume: 0.5 };
const SOUND_PREVIEWS: { role: SoundFileRole; label: MessageKey }[] = [
  { role: "door", label: "prefs.sound.door" },
  { role: "bloop", label: "prefs.sound.bloop" },
  { role: "open", label: "prefs.sound.open" },
];
/**
 * Build de escolha (#65, Task 1): 3 candidatos por papel, para ouvir. O último ouvido vira o som do papel no escritório.
 * Sai depois da escolha, com os arquivos não escolhidos.
 */
const SOUND_CANDIDATES = 3;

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
  /** Avisos dos agentes (#72); null até o app responder. */
  const [agentAlerts, setAgentAlerts] = useState<boolean | null>(null);
  /** Sons de interface (#65); null até o app responder. */
  const [sounds, setSounds] = useState<SoundPrefs | null>(null);
  useEffect(() => {
    void bridge?.prefs?.agentAlerts
      .get()
      .then(setAgentAlerts)
      .catch(() => setAgentAlerts(true));
    void bridge?.prefs?.sounds
      ?.get()
      .then((prefs) => {
        setSounds(prefs);
        uiSound.setPrefs(prefs);
      })
      .catch(() => setSounds(DEFAULT_SOUNDS));
  }, []);
  const updateSounds = (next: SoundPrefs) => {
    const previous = sounds ?? DEFAULT_SOUNDS;
    setSounds(next);
    uiSound.setPrefs(next);
    void bridge?.prefs?.sounds?.set(next).catch(() => {
      setSounds(previous);
      uiSound.setPrefs(previous);
    });
  };
  const [roupa, setRoupa] = useState<Roupa>("cima");
  const [extra, setExtra] = useState<Extra>("oculos");
  const paper = ABAS.find((item) => item.id === aba)!.paper;

  const conteudo = () => {
    switch (aba) {
      case "preferencias": {
        const currentSounds = sounds ?? DEFAULT_SOUNDS;
        const volumePercent = Math.round(currentSounds.volume * 100);
        return (
          <div class="cz-prefs">
            <h3 class="cz-titulo">{t("prefs.tab")}</h3>
            <label class="cz-pref">
              <input
                type="checkbox"
                aria-describedby="cz-pref-alerts-hint"
                checked={agentAlerts ?? true}
                disabled={agentAlerts === null}
                onChange={(event) => {
                  const on = event.currentTarget.checked;
                  setAgentAlerts(on);
                  void bridge.prefs.agentAlerts.set(on).catch(() => setAgentAlerts(!on));
                }}
              />
              <span>{t("prefs.agentAlerts")}</span>
            </label>
            <small id="cz-pref-alerts-hint" class="campo-regra">
              {t("prefs.agentAlertsHint")}
            </small>
            <h3 class="cz-titulo">{t("prefs.sounds")}</h3>
            <label class="cz-pref">
              <input
                type="checkbox"
                checked={currentSounds.on}
                disabled={sounds === null}
                onChange={(event) => updateSounds({ ...currentSounds, on: event.currentTarget.checked })}
              />
              <span>{t("prefs.soundsOn")}</span>
            </label>
            <label class="cz-pref">
              <span>{t("prefs.volume")}</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={volumePercent}
                disabled={sounds === null}
                onInput={(event) => updateSounds({ ...currentSounds, volume: Number(event.currentTarget.value) / 100 })}
              />
              <span>{volumePercent}%</span>
            </label>
            <div class="cz-pecas">
              {SOUND_PREVIEWS.flatMap(({ role, label }) =>
                Array.from({ length: SOUND_CANDIDATES }, (_, index) => {
                  const text = t("prefs.listen", { name: `${t(label)} ${index + 1}` });
                  return (
                    <PostIt key={`${role}-${index}`} paper="neutro" size="pequeno" class="cz-opcao" label={text} hint={null} onClick={() => uiSound.preview(role, `${role}-${index + 1}`)}>
                      {text}
                    </PostIt>
                  );
                }),
              )}
            </div>
          </div>
        );
      }
      case "mesa": {
        const row = <K extends "desk" | "laptop" | "plant">(kind: K, title: MessageKey, values: readonly DeskStyle[K][]) => (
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
      case "cabelo":
        return (
          <>
            <h3 class="cz-titulo">{t("cz.h.hairstyle")}</h3>
            <PieceGrid look={thumbLook} kind="hair" options={HAIR_STYLES} value={look.hair.style} paper={paper} labelOf={nameOf("")} onChange={(style) => style && set({ hair: { ...look.hair, style: style as Appearance["hair"]["style"] } })} />
            <h3 class="cz-titulo">{t("cz.h.color")}</h3>
            <SwatchRow label={t("cz.hairColor")} family="hair" value={look.hair.color} onChange={(color) => set({ hair: { ...look.hair, color } })} />
          </>
        );
      case "rosto":
        return (
          <>
            <h3 class="cz-titulo">{t("cz.h.brows")}</h3>
            <PieceGrid look={thumbLook} kind="brows" options={[null, ...BROWS]} value={look.brows} paper={paper} labelOf={nameOf(t("cz.noneF"))} onChange={(brows) => set({ brows: brows as Appearance["brows"] })} />
            <h3 class="cz-titulo">{t("cz.h.beard")}</h3>
            {look.body === "masculine" ? (
              <PieceGrid look={thumbLook} kind="beard" options={[null, ...BEARDS]} value={look.beard} paper={paper} labelOf={nameOf(t("cz.noneM"))} onChange={(beard) => set({ beard: beard as Appearance["beard"] })} />
            ) : (
              <p class="cz-nota">{t("cz.onlyMasculine")}</p>
            )}
          </>
        );
      case "roupa": {
        const slot = roupa === "cima" ? "top" : roupa === "baixo" ? "legs" : "feet";
        const options = roupa === "cima" ? TOPS : roupa === "baixo" ? LEGS : FEET;
        const colorLabel = roupa === "cima" ? t("cz.color.top") : roupa === "baixo" ? t("cz.color.bottom") : t("cz.color.feet");
        return (
          <>
            <Tabs label={t("cz.outfitPart")} items={translated(ROUPAS)} active={roupa} onChange={setRoupa} size="sub" />
            <h3 class="cz-titulo">{t("cz.h.model")}</h3>
            <PieceGrid
              look={thumbLook}
              kind={slot}
              options={options}
              value={look[slot].style}
              paper={paper}
              labelOf={nameOf("")}
              onChange={(style) => style && set({ [slot]: { ...look[slot], style } } as Partial<Appearance>)}
            />
            <h3 class="cz-titulo">{t("cz.h.color")}</h3>
            <SwatchRow label={colorLabel} family="clothing" value={look[slot].color} onChange={(color) => set({ [slot]: { ...look[slot], color } } as Partial<Appearance>)} />
          </>
        );
      }
      case "extras": {
        if (extra === "oculos") {
          return (
            <>
              <Tabs label={t("cz.extraPiece")} items={translated(EXTRAS)} active={extra} onChange={setExtra} size="sub" />
              <h3 class="cz-titulo">{t("cz.h.model")}</h3>
              <PieceGrid
                look={thumbLook}
                kind="glasses"
                options={[null, ...GLASSES]}
                value={look.glasses?.style ?? null}
                paper={paper}
                labelOf={nameOf(t("cz.noneM"))}
                onChange={(style) => set({ glasses: style ? { style: style as NonNullable<Appearance["glasses"]>["style"], color: look.glasses?.color ?? "Steel" } : null })}
              />
              {look.glasses && (
                <>
                  <h3 class="cz-titulo">{t("cz.h.frameColor")}</h3>
                  <SwatchRow label={t("cz.glassesColor")} family="metal" value={look.glasses.color} onChange={(color) => set({ glasses: { ...look.glasses!, color } })} />
                </>
              )}
            </>
          );
        }
        const [slot, label] = OPTIONAL[extra];
        const color = look[slot];
        return (
          <>
            <Tabs label={t("cz.extraPiece")} items={translated(EXTRAS)} active={extra} onChange={setExtra} size="sub" />
            <h3 class="cz-titulo">{t("cz.h.model")}</h3>
            <PieceGrid
              look={thumbLook}
              kind={slot}
              options={[null, "com"]}
              value={color === null ? null : "com"}
              paper={paper}
              labelOf={(value) => (value === null ? t("cz.without") : t("cz.with"))}
              onChange={(value) => set({ [slot]: value === null ? null : (color ?? "Charcoal") } as Partial<Appearance>)}
            />
            {color !== null && (
              <>
                <h3 class="cz-titulo">{t("cz.h.color")}</h3>
                <SwatchRow label={t(label)} family="clothing" value={color} onChange={(next) => set({ [slot]: next } as Partial<Appearance>)} />
              </>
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
        <Tabs label={t("cz.sections")} items={translated(ABAS)} active={aba} onChange={setAba} />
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
