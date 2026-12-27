import { propDef, propOrigin, type DeskStyle } from "@workforces/protocol";
import { useEffect, useRef } from "preact/hooks";
import { decoBase, deskSprites } from "../game/desk-style-view";

/** Escala da prévia: os pixels do atlas, inteiros e sem suavizar. */
const SCALE = 4;
/** Largura e altura, em pixels do atlas: a mesa (58 × 43) e o vasinho, que passa um pouco do alto dela. */
const WIDTH = 60;
const HEIGHT = 48;
/** A base da mesa na prévia; a do vasinho sai dela pelo mesmo `decoBase` do mapa. */
const DESK_BASE = { x: 30, y: HEIGHT - 1 };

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

/** A prévia da mesa da aba Mesa (#63): a mesa e o vasinho tirados do mesmo atlas do mapa. */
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
        const draw = (sprite: string, base: { x: number; y: number }) => {
          const def = propDef(sprite);
          if (!def) return;
          const origin = propOrigin(def);
          context.drawImage(image, def.x, def.y, def.w, def.h, (base.x - origin.x) * SCALE, (base.y - origin.y) * SCALE, def.w * SCALE, def.h * SCALE);
        };
        draw(sprites.desk, DESK_BASE);
        if (sprites.deco) draw(sprites.deco, decoBase(DESK_BASE));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [style.desk, style.laptop, style.plant]);
  return <canvas ref={canvas} class="cz-mesa-previa" width={WIDTH * SCALE} height={HEIGHT * SCALE} aria-hidden="true" />;
}
