import type { DeskStyle } from "@workforces/protocol";
import { useEffect, useRef } from "preact/hooks";
import { deskSprites } from "../game/desk-style-view";
import { propDef, propOrigin } from "../game/props";

/** Escala da prévia: os pixels do atlas, inteiros e sem suavizar. */
const SCALE = 3;
/** O enfeite fica a 36 px do centro da mesa, como no mapa (`DECO_OFFSET_X` da cena). */
const DECO_OFFSET_X = 36;
/** Largura e altura, em pixels do atlas: a mesa (58) centrada e o enfeite à direita cabem com folga. */
const WIDTH = 104;
const HEIGHT = 44;

let atlas: Promise<HTMLImageElement> | null = null;
const loadAtlas = (): Promise<HTMLImageElement> =>
  (atlas ??= new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => {
      atlas = null;
      reject(new Error("props.png não carregou"));
    };
    image.src = "/sprites/props.png";
  }));

/** A prévia da mesa da aba Mesa (#63): a mesa e o enfeite tirados do mesmo atlas do mapa. */
export function DeskPreview({ style }: { style: DeskStyle }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    void loadAtlas()
      .then((image) => {
        const context = canvas.current?.getContext("2d");
        if (!alive || !context) return;
        context.imageSmoothingEnabled = false;
        context.clearRect(0, 0, WIDTH * SCALE, HEIGHT * SCALE);
        const sprites = deskSprites(style, "desk-wood");
        const draw = (sprite: string, baseX: number) => {
          const def = propDef(sprite);
          if (!def) return;
          const origin = propOrigin(def);
          context.drawImage(image, def.x, def.y, def.w, def.h, (baseX - origin.x) * SCALE, (HEIGHT - origin.y) * SCALE, def.w * SCALE, def.h * SCALE);
        };
        const center = WIDTH / 2 - 8;
        draw(sprites.desk, center);
        if (sprites.deco) draw(sprites.deco, center + DECO_OFFSET_X);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [style.desk, style.laptop, style.plant]);
  return <canvas ref={canvas} class="cz-mesa-previa" width={WIDTH * SCALE} height={HEIGHT * SCALE} aria-hidden="true" />;
}
