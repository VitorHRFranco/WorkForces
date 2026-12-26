import { fork as nodeFork, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { EmbeddedToHost, HostToEmbedded, OfficeFloor } from "@workforces/protocol";

export interface ServerLaunch {
  /** O Node do sistema (o `better-sqlite3` é construído para ele, não para o Electron). */
  node: string;
  entry: string;
  host: string;
  port: number;
  publicUrl: string;
  dataDir: string;
  /** O mapa do escritório (`WF_MAP`). */
  mapFile: string;
  /** O piso a pôr no mapa (`WF_FLOOR`, #126); null não leva a variável. */
  floor: OfficeFloor | null;
  /** O nome do escritório (`WF_OFFICE_NAME`); null não leva a variável. */
  officeName: string | null;
  /** A senha do escritório (`WF_OFFICE_PASSWORD`); null não leva a variável. */
  officePassword: string | null;
  /** Quem é admin (`WF_ADMINS`); null não leva a variável. */
  admins: string | null;
}

export type ServerStart =
  | { ok: true; pin: string; anchor: string }
  | { ok: false; error: "port-in-use" | "failed" | "timeout" }
  /** A planta tem menos mesas do que pessoas com mesa (#126). */
  | { ok: false; error: "plan-too-small"; people: number; desks: number };

/** O nível de cada linha do log do servidor embutido: o `stdout` é rotina; o `stderr` e as falhas da subida são erro. */
export type EmbeddedLogLevel = "info" | "error";

const READY_TIMEOUT_MS = 20_000;
const STOP_TIMEOUT_MS = 5_000;

/** O servidor do escritório num processo filho, controlado pelo canal IPC do `fork`. */
export class EmbeddedServer {
  private child: ChildProcess | null = null;
  private exitListeners: Array<() => void> = [];
  private readonly fork: typeof nodeFork;
  private readonly log: (message: string, level: EmbeddedLogLevel) => void;
  private readonly readyTimeoutMs: number;

  constructor(deps: { fork?: typeof nodeFork; log(message: string, level: EmbeddedLogLevel): void; readyTimeoutMs?: number }) {
    this.fork = deps.fork ?? nodeFork;
    this.log = deps.log;
    this.readyTimeoutMs = deps.readyTimeoutMs ?? READY_TIMEOUT_MS;
  }

  running(): boolean {
    return this.child !== null;
  }

  /** Avisa quando o filho sai sem que ninguém tenha pedido (o `stop` e o prazo de `start` não contam). */
  onExit(listener: () => void): void {
    this.exitListeners.push(listener);
  }

  start(launch: ServerLaunch): Promise<ServerStart> {
    if (this.child) return Promise.resolve({ ok: false, error: "failed" });
    // O filho não herda nenhuma WF_* do app: a configuração dele é só a que o app monta aqui.
    const env: NodeJS.ProcessEnv = {};
    // Sem diferenciar maiúsculas: no Windows, `wf_port` é a mesma variável que `WF_PORT` (#22).
    for (const [key, value] of Object.entries(process.env)) if (!key.toUpperCase().startsWith("WF_")) env[key] = value;
    Object.assign(env, {
      WF_PORT: String(launch.port),
      WF_HOST: launch.host,
      WF_PUBLIC_URL: launch.publicUrl,
      WF_DATA_DIR: launch.dataDir,
      WF_TLS: "self-signed",
      WF_MAP: launch.mapFile,
    });
    if (launch.floor) env.WF_FLOOR = launch.floor;
    if (launch.officeName) env.WF_OFFICE_NAME = launch.officeName;
    if (launch.officePassword) env.WF_OFFICE_PASSWORD = launch.officePassword;
    if (launch.admins) env.WF_ADMINS = launch.admins;
    const child = this.fork(launch.entry, [], { execPath: launch.node, execArgv: [], env, stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true });
    this.child = child;
    for (const [stream, level] of [[child.stdout, "info"], [child.stderr, "error"]] as const) {
      if (stream) createInterface({ input: stream }).on("line", (line) => this.log(`[escritório] ${line}`, level));
    }
    return new Promise<ServerStart>((resolve) => {
      let settled = false;
      let expected = false;
      let ready = false;
      const settle = (result: ServerStart) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      const timer = setTimeout(() => {
        expected = true;
        // SIGKILL, como no prazo do `stop`: o filho que não respondeu pode estar preso na subida, e o SIGTERM cairia no
        // fechamento dele, que espera a subida. Solto já, para a próxima tentativa não esbarrar nele.
        child.kill("SIGKILL");
        if (this.child === child) this.child = null;
        if (!settled) this.log(`[escritório] o servidor não respondeu em ${Math.round(this.readyTimeoutMs / 1000)} s; parei o processo`, "error");
        settle({ ok: false, error: "timeout" });
      }, this.readyTimeoutMs);
      child.on("message", (message: EmbeddedToHost) => {
        if (settled) return;
        if (message?.type === "ready") {
          ready = true;
          settle({ ok: true, pin: message.pin, anchor: message.anchor });
        } else if (message?.type === "failed" && message.reason === "plan-too-small") {
          const { people, desks } = message;
          this.log(`[escritório] a planta tem ${desks} mesas, e ${people} pessoas têm uma`, "error");
          settle({ ok: false, error: "plan-too-small", people, desks });
        } else if (message?.type === "failed") {
          this.log(`[escritório] o servidor não ligou: ${message.message}`, "error");
          settle({ ok: false, error: message.reason === "port-in-use" ? "port-in-use" : "failed" });
        }
      });
      child.on("error", (error) => {
        this.log(`[escritório] erro no processo: ${error.message}`, "error");
        // Sem processo (ex.: o Node não existe) não vem "exit": solta o filho aqui, ou o app nunca mais tenta.
        if (child.pid === undefined && this.child === child) this.child = null;
        settle({ ok: false, error: "failed" });
      });
      child.on("exit", (code) => {
        if (this.child === child) this.child = null;
        if (!settled) this.log(`[escritório] o servidor saiu antes de responder (código ${code})`, "error");
        settle({ ok: false, error: "failed" });
        if (ready && !expected && !this.stopping.has(child)) for (const listener of this.exitListeners) listener();
      });
    });
  }

  /** Conta ao servidor no ar quem é o dono (#127); do próximo ligar em diante ele vem no `launch.admins`. */
  setOwner(name: string): void {
    try {
      this.child?.send({ type: "owner", name } satisfies HostToEmbedded);
    } catch {
      // O filho está saindo: o próximo ligar já leva o dono.
    }
  }

  /** Os filhos que o app mandou parar (a saída deles é esperada). */
  private readonly stopping = new WeakSet<ChildProcess>();

  /** Pede o fim ao filho e, passado o prazo, mata. */
  async stop(timeoutMs = STOP_TIMEOUT_MS): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.stopping.add(child);
    // Nunca subiu ou já saiu: não há "exit" a esperar.
    if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
      if (this.child === child) this.child = null;
      return;
    }
    await new Promise<void>((resolve) => {
      // SIGKILL: um filho preso no fechamento ignoraria o SIGTERM; e o prazo vale mesmo que nenhum "exit" chegue.
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        if (this.child === child) this.child = null;
        resolve();
      }, timeoutMs);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        child.send({ type: "stop" } satisfies HostToEmbedded);
      } catch {
        child.kill("SIGKILL");
      }
    });
  }
}
