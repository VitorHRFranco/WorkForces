import { propDef } from "@workforces/protocol";

/** O desenho de uma peça, recortado do atlas e ajustado a este espaço. */
export function PieceImage({ sprite, width, height }: { sprite: string; width: number; height: number }) {
  const { x, y, w, h } = propDef(sprite)!;
  // Nunca ampliada: lado a lado, dá para ver qual peça é maior.
  const zoom = Math.min(1, width / w, height / h);
  return (
    <span class="decor-imagem" style={{ width: `${width}px`, height: `${height}px` }} aria-hidden="true">
      <i class={zoom < 1 ? "is-menor" : undefined} style={{ width: `${w}px`, height: `${h}px`, backgroundPosition: `-${x}px -${y}px`, zoom }} />
    </span>
  );
}
