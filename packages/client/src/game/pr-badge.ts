import type { PrCi, PullRequest } from "@workforces/protocol";
import Phaser from "phaser";

export const PR_BADGE_HEIGHT = 9;
const FONT_SIZE = 6.5;
/** O desenho é maior que no mapa: com o zoom, continua nítido. */
const DETAIL = 4;
const PAPER = "#1d2027";
const INK = "#e6e8ec";
const COLORS: Record<PrCi | "none", string> = { running: "#f4b41b", passed: "#7fd98a", failed: "#ff7b7b", none: "#9aa3b2" };

/** O sinal do CI, também pela forma: três pontos rodando, um visto se passou, um X se falhou. */
function mark(context: CanvasRenderingContext2D, ci: PrCi, x: number, y: number): void {
  context.lineWidth = 1.1 * DETAIL;
  context.lineCap = "round";
  context.lineJoin = "round";
  const at = (dx: number, dy: number): [number, number] => [x + dx * DETAIL, y + dy * DETAIL];
  context.beginPath();
  if (ci === "running") {
    for (const dx of [-1.9, 0, 1.9]) context.moveTo(...at(dx, 0)), context.arc(...at(dx, 0), 0.6 * DETAIL, 0, Math.PI * 2);
    context.fill();
    return;
  }
  if (ci === "passed") {
    context.moveTo(...at(-1.8, 0.1));
    context.lineTo(...at(-0.5, 1.4));
    context.lineTo(...at(1.9, -1.4));
  } else {
    context.moveTo(...at(-1.5, -1.5));
    context.lineTo(...at(1.5, 1.5));
    context.moveTo(...at(1.5, -1.5));
    context.lineTo(...at(-1.5, 1.5));
  }
  context.stroke();
}

function draw({ number, ci, draft }: PullRequest): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const font = `bold ${FONT_SIZE * DETAIL}px Arial, sans-serif`;
  context.font = font;
  const text = `#${number}`;
  const { width, actualBoundingBoxAscent: ascent } = context.measureText(text);
  const side = 3.5 * DETAIL;
  const icon = ci === null ? 0 : 6.5 * DETAIL;
  canvas.width = Math.ceil(width + side * 2 + icon);
  canvas.height = PR_BADGE_HEIGHT * DETAIL;
  // Trocar o tamanho apaga o resto.
  context.font = font;
  context.strokeStyle = context.fillStyle = COLORS[ci ?? "none"];
  context.beginPath();
  context.roundRect(0, 0, canvas.width, canvas.height, canvas.height / 2);
  context.fill();
  context.fillStyle = PAPER;
  context.beginPath();
  context.roundRect(DETAIL, DETAIL, canvas.width - 2 * DETAIL, canvas.height - 2 * DETAIL, canvas.height / 2);
  context.fill();
  context.fillStyle = draft ? COLORS.none : INK;
  context.fillText(text, side, (canvas.height + ascent) / 2);
  context.fillStyle = COLORS[ci ?? "none"];
  if (ci !== null) mark(context, ci, side + width + icon / 2 + 0.5 * DETAIL, canvas.height / 2);
  return canvas;
}

/** A plaquinha do PR em cima do robô (#120), com a base em `y`. */
export function prBadge(scene: Phaser.Scene, x: number, y: number, pr: PullRequest): Phaser.GameObjects.Image {
  const key = `pr-${pr.number}-${pr.ci}-${pr.draft}`;
  if (!scene.textures.exists(key)) scene.textures.addCanvas(key, draw(pr))!.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return scene.add
    .image(x, y, key)
    .setOrigin(0.5, 1)
    .setScale(1 / DETAIL);
}
