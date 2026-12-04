import type { Appearance } from "@workforces/protocol";
import { PostIt } from "../theme/postit";
import type { Paper } from "../theme/postit-class";
import type { ThumbKind } from "./thumbs";
import { useThumb } from "./use-thumb";

function PieceOption({
  look,
  kind,
  value,
  chosen,
  paper,
  label,
  onChange,
}: {
  look: Appearance;
  kind: ThumbKind;
  value: string | null;
  chosen: boolean;
  paper: Paper;
  label: string;
  onChange: (value: string | null) => void;
}) {
  const thumb = useThumb(look, kind, value);
  return (
    <PostIt paper={chosen ? paper : "neutro"} size="pequeno" class="cz-peca" label={label} hint={null} chosen={chosen} onClick={() => onChange(value)}>
      <span class="cz-peca-thumb">{thumb && <img src={thumb} alt="" width={64} height={64} />}</span>
      <span class="cz-peca-nome">{label}</span>
    </PostIt>
  );
}

/**
 * As opções de uma peça (spec 10): post-its de papel neutro com a miniatura da própria personagem com aquela peça e o nome
 * embaixo; a escolhida fica na cor da aba. Peça sem pixel de frente mostra só o nome.
 */
export function PieceGrid(props: {
  look: Appearance;
  kind: ThumbKind;
  options: readonly (string | null)[];
  value: string | null;
  paper: Paper;
  labelOf: (value: string | null) => string;
  onChange: (value: string | null) => void;
}) {
  return (
    <div class="cz-pecas">
      {props.options.map((option) => (
        <PieceOption
          key={`${props.kind}:${option ?? "nenhum"}`}
          look={props.look}
          kind={props.kind}
          value={option}
          chosen={option === props.value}
          paper={props.paper}
          label={props.labelOf(option)}
          onChange={props.onChange}
        />
      ))}
    </div>
  );
}
