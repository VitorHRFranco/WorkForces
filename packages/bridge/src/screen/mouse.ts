import type { TerminalMouse } from "@workforces/protocol";

export type MouseMode = "none" | "x10" | "vt200" | "drag" | "any";

/** O que o programa pediu ao terminal, até onde a tela espelhada já leu. */
export interface MouseTarget {
  /** Que eventos do mouse ele quer (CSI ?9h, ?1000h, ?1002h, ?1003h). */
  mode: MouseMode;
  /** As posições vão em números (CSI ?1006h), e não em caracteres. */
  sgr: boolean;
  /** A tela cheia, sem histórico (CSI ?1049h). */
  alternate: boolean;
  /** As setas vão como ESC O (CSI ?1h). */
  appCursor: boolean;
}

/** Um passo da roda, para o programa que cuida do mouse, são três linhas para quem rola o histórico. */
const LINES_PER_STEP = 3;
const WHEEL_UP = 64;
const WHEEL_DOWN = 65;
/** O maior valor de um caractere na forma antiga. */
const MAX_BYTE = 255;

/** O mouse do painel (#170) na forma que o programa entende. */
export class MouseEncoder {
  /** Linhas da roda que ainda não fecham um passo. */
  private rest = 0;

  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  /** O que escrever no PTY, um caractere por byte ("" = nada); null = não é do programa: rolar o histórico. */
  bytes(mouse: TerminalMouse, target: MouseTarget): string | null {
    if (mouse.kind === "end") return null;
    if (mouse.kind === "click") return target.mode === "none" ? "" : this.click(mouse.col, mouse.row, target);
    if (target.mode === "none") {
      if (!target.alternate) return null;
      // Como todo terminal: num programa de tela cheia que não usa o mouse (vim, less), a roda vira setas.
      return `\x1b${target.appCursor ? "O" : "["}${mouse.lines < 0 ? "A" : "B"}`.repeat(Math.abs(mouse.lines));
    }
    if (target.mode === "x10") return "";
    if (Math.sign(this.rest) !== Math.sign(mouse.lines)) this.rest = 0;
    this.rest += mouse.lines;
    const steps = Math.trunc(this.rest / LINES_PER_STEP);
    this.rest -= steps * LINES_PER_STEP;
    return this.report(steps < 0 ? WHEEL_UP : WHEEL_DOWN, mouse.col, mouse.row, target, true).repeat(Math.abs(steps));
  }

  private click(col: number, row: number, target: MouseTarget): string {
    const press = this.report(0, col, row, target, true);
    return target.mode === "x10" ? press : press + this.report(0, col, row, target, false);
  }

  private report(button: number, col: number, row: number, target: MouseTarget, press: boolean): string {
    // O console do Windows só lê a forma 1006, e a traduz para o que o programa pediu.
    if (target.sgr || this.platform === "win32") return `\x1b[<${button};${col + 1};${row + 1}${press ? "M" : "m"}`;
    // Na forma antiga, soltar não diz qual botão foi (3).
    const values = [press ? button : 3, col + 1, row + 1].map((value) => value + 32);
    return values.some((value) => value > MAX_BYTE) ? "" : `\x1b[M${String.fromCharCode(...values)}`;
  }
}
