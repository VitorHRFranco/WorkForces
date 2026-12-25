import type Phaser from "phaser";
import { t } from "../i18n";

const COLOR = 0xd3302f;
const PADDING_X = 3;
const HEIGHT = 9;
const RADIUS = 2;

/** O selo vermelho "Ao vivo", ao lado do nome de quem compartilha a tela (#118). */
export class LiveBadge {
  private readonly container: Phaser.GameObjects.Container;
  private readonly text: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene, depth: number) {
    this.text = scene.add.text(PADDING_X, 0, t("map.live"), { fontFamily: "monospace", fontSize: "7px", fontStyle: "bold", color: "#ffffff", resolution: 4 }).setOrigin(0, 0.5);
    const paper = scene.add
      .graphics()
      .fillStyle(COLOR, 1)
      .fillRoundedRect(0, -HEIGHT / 2, Math.ceil(this.text.width) + PADDING_X * 2, HEIGHT, RADIUS);
    this.container = scene.add.container(0, 0, [paper, this.text]).setDepth(depth).setVisible(false);
  }

  /** `left`: onde o selo começa; `middle`: o meio do nome. */
  show(left: number, middle: number): void {
    this.container.setPosition(left, middle).setVisible(true);
  }

  hide(): void {
    this.container.setVisible(false);
  }

  /** O que se lê nele; null escondido. */
  shown(): string | null {
    return this.container.visible ? this.text.text : null;
  }

  destroy(): void {
    this.container.destroy();
  }
}
