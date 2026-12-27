import type { Point, Rect } from "@workforces/protocol";

/** A mão que cutuca (#152), com o dedo para a esquerda. X: contorno; w: branco; s: sombra. */
const HAND = [
  "......XXXX....",
  ".....XwwwwXX..",
  ".XXXXXXwwwwwXX",
  "XwwwwwwwwwwwwX",
  "XwwwwwwwwwwwwX",
  ".XXXXXXwwwwwwX",
  ".....XwwwwwwwX",
  ".....XXXXwwwwX",
  ".....XwwwwwwsX",
  "......XXXwwssX",
  "......XwwwssXX",
  ".......XXXXX..",
];
const COLORS = { X: "#23272a", w: "#fbfaf5", s: "#cdd0ce" };
/** O lado da imagem, em pixels da mão, e o tamanho de cada um na tela. Acima de 32 no total, o Chromium troca o cursor pelo comum junto da borda da janela. */
const SIDE = 16;
const DOT = 2;
/** Quanto a mão recua entre uma cutucada e outra. */
const REST = 2;
/** A ponta do dedo: ali vale o clique. */
const TIP = { x: 1, y: 7 };

function picture(poking: boolean, flipped: boolean): string {
  const paths = Object.entries(COLORS).map(([letter, color]) => {
    let path = "";
    for (const [y, row] of HAND.entries()) {
      for (const { index, 0: run } of row.matchAll(new RegExp(`${letter}+`, "g"))) {
        const x = index + (poking ? 0 : REST);
        path += `M${flipped ? SIDE - x - run.length : x} ${y}h${run.length}v1h-${run.length}z`;
      }
    }
    return `<path fill="${color}" d="${path}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE * DOT}" height="${SIDE * DOT}" viewBox="0 0 ${SIDE} ${SIDE}" shape-rendering="crispEdges">${paths.join("")}</svg>`;
}

/** O cursor em cima de quem dá para cutucar, em CSS. `flipped`: a mão do outro lado, com o dedo para a direita. */
export function nudgeCursor(poking: boolean, flipped: boolean): string {
  return `url("data:image/svg+xml,${encodeURIComponent(picture(poking, flipped))}") ${flipped ? SIDE * DOT - 1 - TIP.x : TIP.x} ${TIP.y}, pointer`;
}

/** Duas cutucadas curtas, e um descanso até as próximas. */
const POKE_MS = 110;
const PERIOD_MS = 1_400;

/** A mão está cutucando, tanto tempo depois de o mouse chegar ou de um clique? Sem as animações, ela fica parada. */
export function isPoking(elapsed: number, animated: boolean): boolean {
  const step = Math.floor((elapsed % PERIOD_MS) / POKE_MS);
  return animated && (step === 0 || step === 2);
}

/** Do ponto do clique até o texto, e até a altura do meio da mão, em pixels da tela. */
const LABEL_GAP = 34;
const LABEL_DROP = 5;

/**
 * Onde pôr o "Cutucar (nome)" ao lado da mão: o meio da base dele, no mapa. Sem espaço à direita, ele e a mão trocam de lado.
 * `pixel`: quanto um pixel da tela mede no mapa, porque o cursor não muda de tamanho com o zoom.
 */
export function besideHand(at: Point, label: { width: number; height: number }, view: Rect, pixel: number): Point & { flipped: boolean } {
  const reach = LABEL_GAP * pixel + label.width;
  const flipped = at.x + reach > view.x + view.width && at.x - reach >= view.x;
  const half = label.width / 2;
  const x = Math.max(view.x + half, Math.min(at.x + (reach - half) * (flipped ? -1 : 1), view.x + view.width - half));
  const y = Math.max(view.y + label.height, Math.min(at.y + LABEL_DROP * pixel + label.height / 2, view.y + view.height));
  return { x, y, flipped };
}
