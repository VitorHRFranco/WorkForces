import Phaser from "phaser";
import { t } from "../i18n";

const COLOR = "#e02b2b";
const FONT_SIZE = 4.5;
/** A altura das letras do nome, com o contorno. */
const HEIGHT = 7;
/** O desenho é maior que no mapa: com o zoom, as pontas redondas continuam lisas. */
const DETAIL = 4;

/** Uma pílula vermelha com o texto em branco; de cada lado, a folga de uma letra de altura. */
function draw(text: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const font = `bold ${FONT_SIZE * DETAIL}px Arial, sans-serif`;
  context.font = font;
  const { width, actualBoundingBoxAscent: letter } = context.measureText(text);
  canvas.width = Math.ceil(width + letter * 2);
  canvas.height = HEIGHT * DETAIL;
  // Trocar o tamanho apaga o resto.
  context.font = font;
  context.fillStyle = COLOR;
  context.beginPath();
  context.roundRect(0, 0, canvas.width, canvas.height, canvas.height / 2);
  context.fill();
  context.fillStyle = "#ffffff";
  context.fillText(text, (canvas.width - width) / 2, (canvas.height + letter) / 2);
  return canvas;
}

/** O selo "Ao vivo", ao lado do nome de quem compartilha a tela (#118). */
export class LiveBadge {
  private readonly text = t("map.live").toUpperCase();
  private readonly image: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, depth: number) {
    const key = `live-${this.text}`;
    if (!scene.textures.exists(key)) scene.textures.addCanvas(key, draw(this.text))!.setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.image = scene.add
      .image(0, 0, key)
      .setOrigin(0, 0.5)
      .setDepth(depth)
      .setVisible(false);
  }

  /** `left`: onde o selo começa; `middle`: o meio do nome; `size`: quanto ele cresce com o nome. */
  show(left: number, middle: number, size: number): void {
    this.image.setScale(size / DETAIL).setPosition(left, middle).setVisible(true);
  }

  hide(): void {
    this.image.setVisible(false);
  }

  /** O que se lê nele; null escondido. */
  shown(): string | null {
    return this.image.visible ? this.text : null;
  }

  destroy(): void {
    this.image.destroy();
  }
}
