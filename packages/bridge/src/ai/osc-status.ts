/** O estado que o programa diz de si mesmo no terminal. */
export type OscState = "idle" | "working" | "blocked" | "done";

const PREFIX = "\x1b]7501;";
/** Uma sequência maior que isso sem fechar é lixo: é largada, e a leitura recomeça. */
const MAX_PENDING = 4096;
/** `error` ("falhou e parou") também é o fim da vez: o dono precisa ver. */
const STATES: Readonly<Record<string, OscState>> = { idle: "idle", working: "working", blocked: "blocked", done: "done", error: "done" };

/**
 * Lê o OSC 7501 (`ESC ] 7501 ; state=… BEL`), com que o Codex e o Antigravity dizem ao terminal se trabalham, esperam ou
 * terminaram (#9). Só o estado interessa: o resto (a mensagem com a pergunta ou a resposta) nunca é lido
 * nem repassado, e só fica na memória até a sequência fechar. Especificação: superlogical.com/rex/docs/build/program-status.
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
        this.pending = body.length <= MAX_PENDING ? text.slice(start) : partialPrefix(text);
        return;
      }
      const closed = body[end] === "\x07" || body[end + 1] === "\\";
      const state = closed ? rootState(body.slice(0, end)) : undefined;
      if (state) this.onState(state);
      text = body.slice(end);
    }
  }
}

/** O estado do próprio programa. Um relato com `id` é de uma tarefa dele (um subagente), e não diz se a vez acabou. */
function rootState(body: string): OscState | undefined {
  const keys = new Map<string, string>();
  for (const pair of body.split(":")) {
    const at = pair.indexOf("=");
    if (at > 0) keys.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
  }
  const state = keys.get("state");
  return state !== undefined && !keys.has("id") && Object.hasOwn(STATES, state) ? STATES[state] : undefined;
}

/** O fim de `text` que ainda pode ser o começo do prefixo, partido entre dois blocos da saída. */
function partialPrefix(text: string): string {
  for (let length = Math.min(PREFIX.length - 1, text.length); length > 0; length--) {
    if (text.endsWith(PREFIX.slice(0, length))) return text.slice(-length);
  }
  return "";
}
