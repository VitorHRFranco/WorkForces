import type { Me } from "@workforces/protocol";
import { ApiError } from "../api";
import { SEND_APPEARANCE_TIMEOUT_MS } from "./send-appearance";

export interface SendNameDeps {
  /** O nome do perfil local (null se a pessoa nunca escolheu). */
  get(): Promise<string | null>;
  /** O nome da conta neste escritório agora. */
  current: string;
  /** Manda ao servidor (`PUT /api/me/name`). */
  put(name: string): Promise<Me>;
  log(message: string): void;
  timeoutMs?: number;
}

/**
 * Antes de abrir o socket, leva o nome do perfil ao escritório, se for outro (#49). Nunca lança e nunca segura a entrada além
 * do prazo. `name` é o nome que vale neste escritório depois: o novo, ou o de antes se não deu (`taken`: é de outra pessoa ali).
 */
export async function sendProfileName(deps: SendNameDeps): Promise<{ result: "ok" | "same" | "taken" | "failed"; name: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<"prazo">((resolve) => {
    timer = setTimeout(() => resolve("prazo"), deps.timeoutMs ?? SEND_APPEARANCE_TIMEOUT_MS);
  });
  const send = async (): Promise<{ result: "ok" | "same"; name: string }> => {
    const wanted = await deps.get();
    if (wanted === null || wanted === deps.current) return { result: "same", name: deps.current };
    return { result: "ok", name: (await deps.put(wanted)).name };
  };
  try {
    const outcome = await Promise.race([send(), deadline]);
    if (outcome !== "prazo") return outcome;
    deps.log("nome: o escritório demorou a responder; entrando sem esperar");
    return { result: "failed", name: deps.current };
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return { result: "taken", name: deps.current };
    deps.log(`nome: não consegui mandar ao escritório (${error instanceof Error ? error.message : String(error)})`);
    return { result: "failed", name: deps.current };
  } finally {
    clearTimeout(timer);
  }
}
