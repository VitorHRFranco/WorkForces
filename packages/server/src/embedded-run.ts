import type { EmbeddedToHost, HostToEmbedded } from "@workforces/protocol";
import { ServerConfigError, loadServerConfig } from "./config.js";
import { PlanTooSmallError, startServer } from "./server.js";

export interface EmbeddedChannel {
  /** Termina quando a mensagem foi entregue ao canal (o `failed` precisa chegar antes de o processo fechar o canal). */
  send(message: EmbeddedToHost): void | Promise<void>;
  onStop(listener: () => void): void;
}

/** Sobe o servidor para o app que o hospeda; conta o resultado pelo canal. `null` quando não subiu. */
export async function runEmbedded(
  env: NodeJS.ProcessEnv,
  channel: EmbeddedChannel,
  log: (message: string) => void,
): Promise<{ close(): Promise<void> } | null> {
  const fail = async (reason: "port-in-use" | "error", message: string): Promise<null> => {
    await channel.send({ type: "failed", reason, message });
    return null;
  };
  let config;
  try {
    config = loadServerConfig(env);
  } catch (error) {
    if (!(error instanceof ServerConfigError)) throw error;
    return fail("error", error.message);
  }
  // Sem TLS próprio não haveria pino, e o app não conseguiria confiar no escritório.
  if (config.tls !== "self-signed") return fail("error", "the embedded server requires WF_TLS=self-signed");
  let server;
  try {
    server = await startServer(config, { log });
  } catch (error) {
    if (error instanceof PlanTooSmallError) {
      await channel.send({ type: "failed", reason: "plan-too-small", people: error.people, desks: error.desks });
      return null;
    }
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") return fail("port-in-use", `port ${config.port} is already in use`);
    return fail("error", error instanceof Error ? error.message : String(error));
  }
  const current = server.ctx.pin?.current();
  if (!current) {
    await server.app.close().catch(() => {});
    return fail("error", "the server didn't generate the certificate");
  }
  channel.send({ type: "ready", pin: current.pin, anchor: current.anchor });
  channel.onStop(() => void server.app.close().catch(() => {}));
  return { close: () => server.app.close() };
}

/** Liga o `runEmbedded` ao canal IPC do `fork`; sem canal, quem rodou não foi o app. */
export async function main(): Promise<void> {
  const send = process.send?.bind(process);
  if (!send) {
    console.error("usage: run it from the WorkForces app");
    process.exit(2);
  }
  const channel: EmbeddedChannel = {
    // O callback do `send` é a entrega: o `disconnect` do fim só vem depois dele, sem depender de o Node descarregar a fila.
    send: (message) => new Promise<void>((resolve) => void send(message, undefined, undefined, () => resolve())),
    // O `main` trata o "stop" por conta própria (fecha e sai).
    onStop: () => {},
  };
  const starting = runEmbedded(process.env, channel, (message) => console.log(message));
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void starting.then((handle) => handle?.close().catch(() => {})).finally(() => process.exit(0));
  };
  process.on("message", (message) => {
    if ((message as HostToEmbedded | null)?.type === "stop") stop();
  });
  // O app caiu: sem ele ninguém para o servidor.
  process.on("disconnect", stop);
  process.once("SIGTERM", stop);
  if (!(await starting)) {
    // Não subiu: o `failed` já foi entregue (o `fail` espera o callback do envio); fecha o canal e deixa o processo acabar.
    process.removeListener("disconnect", stop);
    process.exitCode = 1;
    process.disconnect();
  }
}
