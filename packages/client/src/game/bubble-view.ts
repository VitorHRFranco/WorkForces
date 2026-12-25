import { REACTIONS, type Reaction } from "@workforces/protocol";
import Phaser from "phaser";
import type { BubbleContent } from "./chat-bubble";

/** Prefixo das texturas de reação carregadas no preload (`reaction-thumbs`, …) (#59). */
export const REACTION_TEXTURE_PREFIX = "reaction-";
/**
 * Tamanho da reação no mapa, em pixels do mapa. A imagem é a original de 72 px, reduzida aqui com suavização (a cena
 * troca o filtro dessas texturas): com o zoom da câmera, ela sai nítida em vez de um borrão de 18 px ampliado.
 */
export const REACTION_SIZE = 20;

/** Fundo escuro e um pouco transparente, sem borda, com letra clara: discreto sobre o piso e os móveis (#57). */
const PAPER = 0x1d2027;
const PAPER_ALPHA = 0.88;
const INK = 0xf4f1e8;
const INK_CSS = "#f4f1e8";
const PADDING_X = 3;
const PADDING_Y = 1;
const RADIUS = 2.5;
/** A pontinha que aponta para o nome. */
const TAIL_WIDTH = 6;
const TAIL_HEIGHT = 3;
/** Espaço entre a ponta da bolha e o topo do nome. */
const GAP = 1;
const DOT_RADIUS = 1;
const DOT_SPACING = 4;
const TYPING_SIZE = { width: 18, height: 7 };
/** Um ciclo dos três pontinhos, cada um defasado em um terço. */
const DOT_CYCLE_MS = 1200;
const FADE_MS = 300;
/** Entrada da reação: um pulo curto de escala 0.6 → 1 (#59). */
const POP_FROM = 0.6;
const POP_MS = 120;

/**
 * A bolha em cima de uma pessoa (#57, #59): uma reação rápida, a mensagem do chat ou os três pontinhos enquanto ela digita.
 * O desenho só refaz quando o conteúdo muda; os pontinhos piscam a cada quadro pelo tempo da cena.
 */
export class BubbleView {
  private readonly container: Phaser.GameObjects.Container;
  private readonly paper: Phaser.GameObjects.Graphics;
  private readonly text: Phaser.GameObjects.Text;
  private readonly dots: Phaser.GameObjects.Arc[];
  private readonly reaction: Phaser.GameObjects.Image;
  /** O que está desenhado agora ("" = nada). */
  private shown = "";
  private fading: Phaser.Tweens.Tween | null = null;
  private popping: Phaser.Tweens.Tween | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    depth: number,
  ) {
    this.paper = scene.add.graphics();
    this.text = scene.add.text(0, 0, "", { fontFamily: "monospace", fontSize: "7px", color: INK_CSS, resolution: 4 }).setOrigin(0.5, 1);
    this.dots = [0, 1, 2].map((i) => scene.add.circle((i - 1) * DOT_SPACING, 0, DOT_RADIUS, INK));
    this.reaction = scene.add.image(0, 0, `${REACTION_TEXTURE_PREFIX}${REACTIONS[0]}`).setOrigin(0.5, 1).setVisible(false);
    this.container = scene.add.container(0, 0, [this.paper, this.text, ...this.dots, this.reaction]).setDepth(depth).setVisible(false);
  }

  show(content: Exclude<BubbleContent, null>, time: number): void {
    const key = content.kind === "typing" ? "\u0000typing" : content.kind === "reaction" ? `\u0000reaction:${content.reaction}` : content.lines.join("\n");
    if (this.fading || !this.container.visible) {
      this.fading?.stop();
      this.fading = null;
      this.container.setAlpha(1).setVisible(true);
    }
    if (key !== this.shown) {
      this.shown = key;
      if (content.kind === "typing") this.drawTyping();
      else if (content.kind === "reaction") this.drawReaction(content.reaction);
      else this.drawMessage(content.lines);
    }
    if (content.kind === "typing") {
      this.dots.forEach((dot, i) => {
        const phase = ((time / DOT_CYCLE_MS) * 2 - (i * 2) / 3) * Math.PI;
        dot.setAlpha(0.3 + 0.7 * Math.max(0, Math.sin(phase)));
      });
    }
  }

  /** Some com um fade curto; sem nada na tela, não faz nada. */
  hide(): void {
    if (!this.container.visible || this.fading) return;
    this.fading = this.scene.tweens.add({
      targets: this.container,
      alpha: 0,
      duration: FADE_MS,
      onComplete: () => {
        this.fading = null;
        this.shown = "";
        this.container.setVisible(false);
      },
    });
  }

  /** `nameTop` é o topo do nome da pessoa: a ponta da bolha fica logo acima, e ela cresce junto com ele. */
  setPosition(x: number, nameTop: number, size: number): void {
    this.container.setScale(size).setPosition(Math.round(x), Math.round(nameTop - GAP));
  }

  destroy(): void {
    this.fading?.stop();
    this.stopPop();
    this.container.destroy();
  }

  private stopPop(): void {
    this.popping?.stop();
    this.popping = null;
  }

  private drawReaction(reaction: Reaction): void {
    this.stopPop();
    this.paper.setVisible(false);
    this.text.setVisible(false);
    for (const dot of this.dots) dot.setVisible(false);
    this.reaction.setTexture(`${REACTION_TEXTURE_PREFIX}${reaction}`);
    const scale = REACTION_SIZE / this.reaction.width;
    this.reaction.setScale(scale * POP_FROM).setVisible(true);
    this.popping = this.scene.tweens.add({
      targets: this.reaction,
      scale,
      duration: POP_MS,
      onComplete: () => {
        this.popping = null;
      },
    });
  }

  private drawMessage(lines: string[]): void {
    this.stopPop();
    this.reaction.setVisible(false);
    this.text.setText(lines).setVisible(true);
    for (const dot of this.dots) dot.setVisible(false);
    const width = Math.ceil(this.text.width) + PADDING_X * 2;
    const height = Math.ceil(this.text.height) + PADDING_Y * 2;
    this.drawPaper(width, height);
    this.text.setPosition(0, -TAIL_HEIGHT - PADDING_Y);
  }

  private drawTyping(): void {
    this.stopPop();
    this.reaction.setVisible(false);
    this.text.setVisible(false);
    this.drawPaper(TYPING_SIZE.width, TYPING_SIZE.height);
    const middle = -TAIL_HEIGHT - TYPING_SIZE.height / 2;
    this.dots.forEach((dot, i) => dot.setVisible(true).setPosition((i - 1) * DOT_SPACING, middle));
  }

  /** O papel com a pontinha embaixo, no meio; (0, 0) é a ponta. */
  private drawPaper(width: number, height: number): void {
    const left = -Math.round(width / 2);
    const top = -TAIL_HEIGHT - height;
    this.paper
      .setVisible(true)
      .clear()
      .fillStyle(PAPER, PAPER_ALPHA)
      .fillRoundedRect(left, top, width, height, RADIUS)
      .fillTriangle(-TAIL_WIDTH / 2, -TAIL_HEIGHT, TAIL_WIDTH / 2, -TAIL_HEIGHT, 0, 0);
  }
}
