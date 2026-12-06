import { appearanceKey, type Appearance } from "@workforces/protocol";
import { useEffect, useRef } from "preact/hooks";
import { composeFrame, composeSheet, layersOf, type Rgba } from "../game/compose";
import { partLoader as loader } from "../game/part-loader";
import { PERSON_FRAME } from "../game/people";
import { t } from "../i18n";

const SCALE = 2;
const DIRECTIONS = 4;
const WALK_FRAMES = 8;
const FPS = 12;
/** No palco: só o quadro parado de frente (coluna 0, linha 2 da folha), em escala 4 (256×256). */
const STAGE_SCALE = 4;
const FRONT_ROW = 2;

/** Desenha a imagem num canvas do tamanho dela. */
function toCanvas(image: Rgba): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  const data = context.createImageData(image.width, image.height);
  data.data.set(image.data);
  context.putImageData(data, 0, 0);
  return canvas;
}

/**
 * Monta a aparência, lendo antes as peças que ela usa: a folha inteira para andar, ou, no palco, só o quadro parado de frente
 * (uns 20 vezes mais barato; o Personalizar remonta a cada troca de cor).
 */
async function imageOf(appearance: Appearance, stage: boolean): Promise<HTMLCanvasElement> {
  const files = [...new Set(layersOf(appearance).map((layer) => layer.file))];
  const images = new Map<string, Rgba>();
  await Promise.all(files.map(async (file) => images.set(file, await loader.load(file))));
  const part = (file: string) => images.get(file)!;
  return toCanvas(stage ? composeFrame(appearance, part, 0, FRONT_ROW).image : composeSheet(appearance, part));
}

/**
 * O personagem: `"quatro"` (padrão) anda nas 4 direções (cima, esquerda, baixo, direita), lado a lado; `"palco"` mostra só o quadro
 * parado de frente, grande, para a tela inicial e o Personalizar.
 */
export function CharacterPreview({ appearance, pose = "quatro" }: { appearance: Appearance; pose?: "quatro" | "palco" }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sheetRef = useRef<HTMLCanvasElement | null>(null);
  const key = appearanceKey(appearance);
  const stage = pose === "palco";

  // Remonta só quando a aparência muda; enquanto monta, a imagem anterior continua.
  useEffect(() => {
    let alive = true;
    imageOf(appearance, stage).then(
      (sheet) => {
        if (!alive) return;
        sheetRef.current = sheet;
        if (stage) drawStage();
      },
      (error: unknown) => console.warn("não consegui montar a prévia do personagem", error),
    );
    return () => {
      alive = false;
    };
  }, [key, stage]);

  const drawStage = () => {
    const canvas = canvasRef.current;
    const sheet = sheetRef.current;
    if (!canvas || !sheet) return;
    const context = canvas.getContext("2d")!;
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(sheet, 0, 0, PERSON_FRAME, PERSON_FRAME, 0, 0, canvas.width, canvas.height);
  };

  useEffect(() => {
    if (stage) return;
    let frame = 0;
    const timer = window.setInterval(() => {
      const canvas = canvasRef.current;
      const sheet = sheetRef.current;
      if (!canvas || !sheet) return;
      const context = canvas.getContext("2d")!;
      context.imageSmoothingEnabled = false;
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (let row = 0; row < DIRECTIONS; row++) {
        const size = PERSON_FRAME * SCALE;
        context.drawImage(sheet, frame * PERSON_FRAME, row * PERSON_FRAME, PERSON_FRAME, PERSON_FRAME, row * size, 0, size, size);
      }
      frame = (frame + 1) % WALK_FRAMES;
    }, 1000 / FPS);
    return () => window.clearInterval(timer);
  }, [stage]);

  return stage ? (
    <canvas ref={canvasRef} class="character-preview palco" width={PERSON_FRAME * STAGE_SCALE} height={PERSON_FRAME * STAGE_SCALE} aria-label={t("cz.preview")} />
  ) : (
    <canvas ref={canvasRef} class="character-preview" width={PERSON_FRAME * SCALE * DIRECTIONS} height={PERSON_FRAME * SCALE} aria-label={t("cz.preview")} />
  );
}
