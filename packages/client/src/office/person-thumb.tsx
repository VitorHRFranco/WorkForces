import { appearanceKey, type Appearance } from "@workforces/protocol";
import { useEffect, useRef } from "preact/hooks";
import { composeFrame, layersOf, type Rgba } from "../game/compose";
import { partLoader as loader } from "../game/part-loader";
import { PERSON_FRAME } from "../game/people";

/** O quadro parado de frente fica na linha 2 da folha (coluna 0), como no palco do `CharacterPreview`. */
const FRONT_ROW = 2;
/** A miniatura tem metade do quadro: 32×32. */
const THUMB = PERSON_FRAME / 2;

/** Monta só o quadro parado de frente da aparência, lendo antes as peças que ela usa (o mesmo carregamento do `CharacterPreview`). */
async function frontFrame(appearance: Appearance): Promise<HTMLCanvasElement> {
  const files = [...new Set(layersOf(appearance).map((layer) => layer.file))];
  const images = new Map<string, Rgba>();
  await Promise.all(files.map(async (file) => images.set(file, await loader.load(file))));
  const { image } = composeFrame(appearance, (file) => images.get(file)!, 0, FRONT_ROW);
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  const data = context.createImageData(image.width, image.height);
  data.data.set(image.data);
  context.putImageData(data, 0, 0);
  return canvas;
}

/** O personagem em miniatura (32×32, de frente) para a lista "Quem está aqui" (#62). Só visual: o nome vem ao lado. */
export function PersonThumb({ appearance }: { appearance: Appearance }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const key = appearanceKey(appearance);

  // Remonta só quando a aparência muda; enquanto monta, a imagem anterior continua.
  useEffect(() => {
    let alive = true;
    frontFrame(appearance).then(
      (frame) => {
        const canvas = canvasRef.current;
        if (!alive || !canvas) return;
        const context = canvas.getContext("2d")!;
        context.imageSmoothingEnabled = false;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(frame, 0, 0, PERSON_FRAME, PERSON_FRAME, 0, 0, THUMB, THUMB);
      },
      (error: unknown) => console.warn("não consegui montar a miniatura do personagem", error),
    );
    return () => {
      alive = false;
    };
  }, [key]);

  return <canvas ref={canvasRef} class="person-thumb" width={THUMB} height={THUMB} aria-hidden="true" />;
}
