import type { RobotStyle } from "@workforces/protocol";
import { useEffect, useRef } from "preact/hooks";
import { robotAccessoryKey, robotTextureKey } from "../game/desk-layout";

/** Escala da prévia: os pixels da folha do robô, inteiros e sem suavizar. */
const SCALE = 6;
/** Tamanho de um quadro da folha do robô (48×28 com 2 quadros de 24×28). */
const FRAME_W = 24;
const FRAME_H = 28;

const cache = new Map<string, Promise<HTMLImageElement>>();

function loadSprite(url: string): Promise<HTMLImageElement> {
  let promise = cache.get(url);
  if (!promise) {
    promise = new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => {
        cache.delete(url);
        reject(new Error(`${url} não carregou`));
      };
      image.src = url;
    });
    cache.set(url, promise);
  }
  return promise;
}

/** A prévia do robô na aba Robô (#75): cor escolhida com o acessório desenhado por cima, sem suavizar. */
export function RobotPreview({ style }: { style: RobotStyle }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    const baseUrl = `/sprites/${robotTextureKey(style.color)}.png`;
    const accKey = robotAccessoryKey(style.accessory);
    const accUrl = accKey ? `/sprites/${accKey}.png` : null;
    void Promise.all([loadSprite(baseUrl), accUrl ? loadSprite(accUrl) : Promise.resolve(null)])
      .then(([base, accessory]) => {
        const context = canvas.current?.getContext("2d");
        if (!alive || !context) return;
        context.imageSmoothingEnabled = false;
        context.clearRect(0, 0, FRAME_W * SCALE, FRAME_H * SCALE);
        context.drawImage(base, 0, 0, FRAME_W, FRAME_H, 0, 0, FRAME_W * SCALE, FRAME_H * SCALE);
        if (accessory) context.drawImage(accessory, 0, 0, FRAME_W, FRAME_H, 0, 0, FRAME_W * SCALE, FRAME_H * SCALE);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [style.color, style.accessory]);
  return <canvas ref={canvas} class="cz-robo-previa" width={FRAME_W * SCALE} height={FRAME_H * SCALE} aria-hidden="true" />;
}
