import { FLOOR_COLS, FLOOR_ROWS, PLAN_SIZE, type OfficeDesign } from "@workforces/protocol";
import { t } from "../../i18n";
import { previewArt } from "./design-options";

/** Um bloco do mapa na prévia, que é desenhada na metade do tamanho. */
const TILE = 16;

/** A prévia do escritório (#126), no lugar do palco: a planta no visual e com o piso escolhidos, o nome e uma linha sobre ela. */
export function PlanPreview({ design }: { design: OfficeDesign }) {
  const { cols, rows } = PLAN_SIZE[design.plan];
  const { image, floor, tiled } = previewArt(design);
  const name = `${t(`design.plan.${design.plan}`)} · ${t(`design.look.${design.look}`)}`;
  return (
    <figure class="previa">
      <img
        class="previa-planta"
        src={image}
        alt={name}
        width={cols * TILE}
        height={rows * TILE}
        style={{ backgroundImage: `url("${floor}")`, backgroundSize: tiled ? `${(100 * FLOOR_COLS) / cols}% ${(100 * FLOOR_ROWS) / rows}%` : "100% 100%" }}
      />
      <figcaption>
        <span class="previa-nome wf-titulo">{name}</span>
        <span class="vista-nota">{t(`design.about.${design.plan}`)}</span>
      </figcaption>
    </figure>
  );
}
