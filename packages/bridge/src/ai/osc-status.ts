/** O estado que o programa diz de si mesmo no terminal. */
export type OscState = "idle" | "working" | "blocked" | "done";

/** O começo de toda sequência OSC, ou o reiniciar do terminal (ESC c), que apaga o que o programa disse. */
const OSC = "\x1b]";
const START = /\x1b[\]c]/;
/** Uma sequência maior que isso sem fechar é lixo: é largada, e a leitura recomeça. */
const MAX_PENDING = 4096;
/** `error` ("falhou e parou") também é o fim da vez: o dono precisa ver. */
const STATES: Readonly<Record<string, OscState>> = { idle: "idle", working: "working", blocked: "blocked", done: "done", error: "done" };
/** Não é um estado: apaga o último. Quem trabalhava parou (#172). */
const CLEAR = "clear";

/** O começo do título com que o Codex diz que espera uma resposta (uma pergunta ou uma permissão), mesmo depois do `done`. */
const ACTION_REQUIRED = "[ ! ] Action Required";

/**
 * Lê o OSC 7501 (`ESC ] 7501 ; state=… BEL`), com que o Codex e o Antigravity dizem ao terminal se trabalham, esperam ou
 * terminaram (#9). Só o estado interessa: o resto (a mensagem com a pergunta ou a resposta) nunca é lido
 * nem repassado, e só fica na memória até a sequência fechar. Especificação: superlogical.com/rex/docs/build/program-status.
 * Do título (OSC 0 e 2) só se olha o começo: com "[ ! ] Action Required", o Codex espera o dono, e o `done` que ele
 * manda ao parar na pergunta não diz isso (visto no Codex 0.178).
 */
export class OscStatus {
  private pending = "";
  /** O último estado do OSC 7501. */
  private reported: OscState | null = null;
  /** O título diz que o programa espera o dono. */
  private required = false;
  /** A vez terminou com a pergunta na tela: o Codex tira o título e diz que parou, mas ainda espera o dono. */
  private holding = false;

  constructor(private readonly onState: (state: OscState) => void) {}

  push(chunk: string): void {
    let text = this.pending + chunk;
    this.pending = "";
    for (;;) {
      const start = text.search(START);
      if (start < 0) {
        // O ESC do fim pode ser o começo da próxima sequência.
        this.pending = text.endsWith("\x1b") ? "\x1b" : "";
        return;
      }
      const body = text.slice(start + OSC.length);
      if (text[start + 1] === "c") {
        this.clear();
        text = body;
        continue;
      }
      // Fecha com BEL ou ESC \; um ESC seguido de outra coisa interrompe a sequência.
      const end = body.search(/[\x07\x1b]/);
      if (end < 0 || (body[end] === "\x1b" && end === body.length - 1)) {
        this.pending = body.length <= MAX_PENDING ? text.slice(start) : text.endsWith("\x1b") ? "\x1b" : "";
        return;
      }
      if (body[end] === "\x07" || body[end + 1] === "\\") this.sequence(body.slice(0, end));
      text = body.slice(end);
    }
  }

  private report(state: OscState): void {
    this.reported = state;
    if (this.required || (this.holding && (state === "idle" || state === "done"))) return;
    this.holding = false;
    this.onState(state);
  }

  private clear(): void {
    if (this.reported !== null) this.report("idle");
  }

  private sequence(body: string): void {
    const semicolon = body.indexOf(";");
    const code = body.slice(0, semicolon);
    if (code === "7501") {
      const state = rootState(body.slice(semicolon + 1));
      if (state === CLEAR) this.clear();
      else if (state !== undefined) this.report(state);
    } else if (code === "0" || code === "2") {
      const required = body.startsWith(ACTION_REQUIRED, semicolon + 1);
      if (required === this.required) return;
      this.required = required;
      if (required) this.onState("blocked");
      else if (this.reported === "done") {
        // O título some quando a vez termina, com a pergunta ainda na tela: segue esperando até o programa voltar a trabalhar.
        this.holding = true;
        this.onState("blocked");
      } else this.onState(this.reported ?? "idle");
    }
  }
}

/** O estado do próprio programa. Um relato com `id` é de uma tarefa dele (um subagente), e não diz se a vez acabou. */
function rootState(body: string): OscState | typeof CLEAR | undefined {
  const keys = new Map<string, string>();
  for (const pair of body.split(":")) {
    const at = pair.indexOf("=");
    if (at > 0) keys.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
  }
  const state = keys.get("state");
  if (state === undefined || keys.has("id")) return undefined;
  if (state === CLEAR) return CLEAR;
  return Object.hasOwn(STATES, state) ? STATES[state] : undefined;
}
