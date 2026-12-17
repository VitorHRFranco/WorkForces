/** O estado que o programa diz de si mesmo no terminal. */
export type OscState = "idle" | "working" | "blocked" | "done";

const PREFIX = "\x1b]7501;";
/** Uma sequência maior que isso sem fechar é lixo: é largada, e a leitura recomeça. */
const MAX_PENDING = 4096;
const STATE = /^state=(idle|working|blocked|done)(?::|$)/;

/**
 * Lê o OSC 7501 (`ESC ] 7501 ; state=… BEL`), com que o Codex e o Antigravity dizem ao terminal se trabalham, esperam ou
 * terminaram (#9). Só o estado interessa: o resto (a mensagem com a pergunta ou a resposta) nunca é guardado nem repassado.
 */
export class OscStatus {
  private pending = "";

  constructor(private readonly onState: (state: OscState) => void) {}

  push(chunk: string): void {
    let text = this.pending + chunk;
    this.pending = "";
    for (;;) {
      const start = text.indexOf(PREFIX);
      if (start < 0) {
        this.pending = partialPrefix(text);
        return;
      }
      const body = text.slice(start + PREFIX.length);
      // Fecha com BEL ou ESC \; um ESC seguido de outra coisa interrompe a sequência.
      const end = body.search(/[\x07\x1b]/);
      if (end < 0 || (body[end] === "\x1b" && end === body.length - 1)) {
        if (body.length <= MAX_PENDING) this.pending = text.slice(start);
        return;
      }
      const closed = body[end] === "\x07" || body[end + 1] === "\\";
      const state = closed ? STATE.exec(body.slice(0, end))?.[1] : undefined;
      if (state) this.onState(state as OscState);
      text = body.slice(end);
    }
  }
}

/** O fim de `text` que ainda pode ser o começo do prefixo, partido entre dois blocos da saída. */
function partialPrefix(text: string): string {
  for (let length = Math.min(PREFIX.length - 1, text.length); length > 0; length--) {
    if (text.endsWith(PREFIX.slice(0, length))) return text.slice(-length);
  }
  return "";
}
