import { BEARDS, BROWS, FEET, GLASSES, HAIR_STYLES, LEGS, TOPS, type Appearance } from "@workforces/protocol";
import { useEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { CharacterPreview } from "./character-preview";
import { BODY_LABELS, LABELS, randomAppearance, withBody } from "./options";
import { PieceGrid } from "./piece-grid";
import { SAVE_MESSAGES, saveAppearance, type SaveResult } from "./save";
import { SwatchRow } from "./swatch-row";
import { Tabs } from "./tabs";

export interface CustomizeScreenProps {
  mode: "first" | "edit";
  initial: Appearance;
  /** Manda ao escritório aberto; null fora de um escritório. */
  putOffice: ((appearance: Appearance) => Promise<void>) | null;
  onDone(): void;
  /** Avisa quando um salvar começa (true) e termina (false): o modal não fecha no meio. */
  onBusyChange?(busy: boolean): void;
}

type Aba = "corpo" | "cabelo" | "rosto" | "roupa" | "extras";
type Roupa = "cima" | "baixo" | "pes";
type Extra = "oculos" | "cardiga" | "suspensorio" | "gravata";

const ABAS: { id: Aba; label: string; paper: "amarelo" | "rosa" | "azul" | "verde" | "laranja" }[] = [
  { id: "corpo", label: "Corpo", paper: "amarelo" },
  { id: "cabelo", label: "Cabelo", paper: "rosa" },
  { id: "rosto", label: "Rosto", paper: "azul" },
  { id: "roupa", label: "Roupa", paper: "verde" },
  { id: "extras", label: "Extras", paper: "laranja" },
];
const ROUPAS: { id: Roupa; label: string; paper: "verde" }[] = [
  { id: "cima", label: "Em cima", paper: "verde" },
  { id: "baixo", label: "Embaixo", paper: "verde" },
  { id: "pes", label: "Pés", paper: "verde" },
];
const EXTRAS: { id: Extra; label: string; paper: "laranja" }[] = [
  { id: "oculos", label: "Óculos", paper: "laranja" },
  { id: "cardiga", label: "Cardigã", paper: "laranja" },
  { id: "suspensorio", label: "Suspensório", paper: "laranja" },
  { id: "gravata", label: "Gravata", paper: "laranja" },
];
const OPTIONAL = { cardiga: ["cardigan", "Cardigã"], suspensorio: ["suspenders", "Suspensório"], gravata: ["bowtie", "Gravata"] } as const;

const nameOf =
  (none: string) =>
  (value: string | null): string =>
    value === null ? none : (LABELS[value] ?? value);

/**
 * A tela "Personalizar": prévia andando, as escolhas de cada parte, "Aleatório", "Pronto" e (fora da primeira vez) "Cancelar".
 * Se o perfil não grava, a tela continua editável para tentar de novo (e, na primeira vez, deixa continuar assim mesmo).
 * Se o escritório recusou ou não respondeu, o personagem já está no perfil: a tela trava com o aviso, e a saída é o "Fechar" do modal.
 */
export function CustomizeScreen({ mode, initial, putOffice, onDone, onBusyChange }: CustomizeScreenProps) {
  const [look, setLook] = useState<Appearance>(initial);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Exclude<SaveResult, "saved"> | null>(null);
  const set = (patch: Partial<Appearance>) => setLook((current) => ({ ...current, ...patch }));
  /** O escritório recusou ou não respondeu: o salvar já aconteceu no perfil, não há mais o que editar. */
  const settled = result === "office-refused" || result === "office-unreachable";
  // Um salvar que termina depois de a tela sair de cena não faz nada: o `onDone` dele fecharia o modal que estiver aberto agora.
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const save = async () => {
    setBusy(true);
    onBusyChange?.(true);
    const saved = await saveAppearance(look, { setProfile: (appearance) => bridge.appearance.set(appearance), putOffice });
    if (!mounted.current) return;
    setBusy(false);
    onBusyChange?.(false);
    if (saved === "saved") onDone();
    else setResult(saved);
  };

  const [aba, setAba] = useState<Aba>("corpo");
  const [roupa, setRoupa] = useState<Roupa>("cima");
  const [extra, setExtra] = useState<Extra>("oculos");
  const paper = ABAS.find((item) => item.id === aba)!.paper;

  const conteudo = () => {
    switch (aba) {
      case "corpo":
        return (
          <>
            <h3 class="cz-titulo">Corpo</h3>
            <div class="cz-pecas">
              {(["feminine", "masculine"] as const).map((body) => (
                <PostIt
                  key={body}
                  paper={look.body === body ? paper : "neutro"}
                  size="pequeno"
                  class="cz-opcao"
                  label={BODY_LABELS[body]}
                  hint={null}
                  chosen={look.body === body}
                  onClick={() => setLook((current) => withBody(current, body))}
                >
                  {BODY_LABELS[body]}
                </PostIt>
              ))}
            </div>
            <h3 class="cz-titulo">Tom de pele</h3>
            <SwatchRow label="Pele" family="skin" value={look.skin} free={false} nameOf={(_name, index) => `Tom de pele ${index + 1}`} onChange={(skin) => set({ skin: skin as Appearance["skin"] })} />
          </>
        );
      case "cabelo":
        return (
          <>
            <h3 class="cz-titulo">Penteado</h3>
            <PieceGrid look={look} kind="hair" options={HAIR_STYLES} value={look.hair.style} paper={paper} labelOf={nameOf("")} onChange={(style) => style && set({ hair: { ...look.hair, style: style as Appearance["hair"]["style"] } })} />
            <h3 class="cz-titulo">Cor</h3>
            <SwatchRow label="Cabelo" family="hair" value={look.hair.color} onChange={(color) => set({ hair: { ...look.hair, color } })} />
          </>
        );
      case "rosto":
        return (
          <>
            <h3 class="cz-titulo">Sobrancelha</h3>
            <PieceGrid look={look} kind="brows" options={[null, ...BROWS]} value={look.brows} paper={paper} labelOf={nameOf("Nenhuma")} onChange={(brows) => set({ brows: brows as Appearance["brows"] })} />
            <h3 class="cz-titulo">Barba e bigode</h3>
            {look.body === "masculine" ? (
              <PieceGrid look={look} kind="beard" options={[null, ...BEARDS]} value={look.beard} paper={paper} labelOf={nameOf("Nenhum")} onChange={(beard) => set({ beard: beard as Appearance["beard"] })} />
            ) : (
              <p class="cz-nota">Só no corpo Masculino.</p>
            )}
          </>
        );
      case "roupa": {
        const slot = roupa === "cima" ? "top" : roupa === "baixo" ? "legs" : "feet";
        const options = roupa === "cima" ? TOPS : roupa === "baixo" ? LEGS : FEET;
        const colorLabel = roupa === "cima" ? "Camisa" : roupa === "baixo" ? "Peça de baixo" : "Pés";
        return (
          <>
            <Tabs label="Parte da roupa" items={ROUPAS} active={roupa} onChange={setRoupa} size="sub" />
            <h3 class="cz-titulo">Modelo</h3>
            <PieceGrid
              look={look}
              kind={slot}
              options={options}
              value={look[slot].style}
              paper={paper}
              labelOf={nameOf("")}
              onChange={(style) => style && set({ [slot]: { ...look[slot], style } } as Partial<Appearance>)}
            />
            <h3 class="cz-titulo">Cor</h3>
            <SwatchRow label={colorLabel} family="clothing" value={look[slot].color} onChange={(color) => set({ [slot]: { ...look[slot], color } } as Partial<Appearance>)} />
          </>
        );
      }
      case "extras": {
        if (extra === "oculos") {
          return (
            <>
              <Tabs label="Peça extra" items={EXTRAS} active={extra} onChange={setExtra} size="sub" />
              <h3 class="cz-titulo">Modelo</h3>
              <PieceGrid
                look={look}
                kind="glasses"
                options={[null, ...GLASSES]}
                value={look.glasses?.style ?? null}
                paper={paper}
                labelOf={nameOf("Nenhum")}
                onChange={(style) => set({ glasses: style ? { style: style as NonNullable<Appearance["glasses"]>["style"], color: look.glasses?.color ?? "Steel" } : null })}
              />
              {look.glasses && (
                <>
                  <h3 class="cz-titulo">Cor da armação</h3>
                  <SwatchRow label="Óculos" family="metal" value={look.glasses.color} onChange={(color) => set({ glasses: { ...look.glasses!, color } })} />
                </>
              )}
            </>
          );
        }
        const [slot, label] = OPTIONAL[extra];
        const color = look[slot];
        return (
          <>
            <Tabs label="Peça extra" items={EXTRAS} active={extra} onChange={setExtra} size="sub" />
            <h3 class="cz-titulo">Modelo</h3>
            <PieceGrid
              look={look}
              kind={slot}
              options={[null, "com"]}
              value={color === null ? null : "com"}
              paper={paper}
              labelOf={(value) => (value === null ? "Sem" : "Com")}
              onChange={(value) => set({ [slot]: value === null ? null : (color ?? "Charcoal") } as Partial<Appearance>)}
            />
            {color !== null && (
              <>
                <h3 class="cz-titulo">Cor</h3>
                <SwatchRow label={label} family="clothing" value={color} onChange={(next) => set({ [slot]: next } as Partial<Appearance>)} />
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
            <h1 class="wf-titulo">Seu personagem</h1>
            <p class="cz-frase">Escolha como você aparece nos escritórios. Dá para mudar depois em Personalizar.</p>
          </>
        ) : (
          <p class="cz-frase">É assim que os colegas veem você no escritório.</p>
        )}
        <div class="cz-palco">
          <CharacterPreview appearance={look} pose="palco" />
        </div>
        <PostIt paper="roxo" size="grande" class="cz-aleatorio" label="Aleatório" hint={null} disabled={busy || settled} onClick={() => setLook(randomAppearance())}>
          <Icon name="dado" size={24} />
          Aleatório
        </PostIt>
      </div>
      <div class="cz-direita">
        <Tabs label="Partes do personagem" items={ABAS} active={aba} onChange={setAba} />
        {/* Um <fieldset> desabilitado desabilita tudo o que está dentro: trava enquanto salva (o que vai ao perfil é o que está na tela) e depois do aviso do escritório. */}
        <fieldset class="cz-painel" disabled={settled || busy}>
          {conteudo()}
        </fieldset>
        {result && (
          <p class="customize-status" role="status">
            {SAVE_MESSAGES[result]}
            {mode === "first" && result === "invalid" && " Você pode tentar de novo ou continuar; o WorkForces pergunta de novo na próxima vez que abrir."}
          </p>
        )}
        {!settled && (
          <div class="customize-actions">
            {mode === "edit" && (
              <PostIt paper="escuro-2" size="grande" class="cz-acao" label="Cancelar" hint={null} disabled={busy} onClick={onDone}>
                Cancelar
              </PostIt>
            )}
            {mode === "first" && result === "invalid" && (
              <PostIt paper="escuro-2" size="grande" class="cz-acao" label="Continuar assim mesmo" hint={null} disabled={busy} onClick={onDone}>
                Continuar assim mesmo
              </PostIt>
            )}
            <PostIt paper="amarelo" size="grande" class="cz-acao" label="Pronto" hint={null} disabled={busy} onClick={() => void save()}>
              <Icon name="check" size={22} />
              Pronto
            </PostIt>
          </div>
        )}
      </div>
    </div>
  );
}
