import type { Appearance } from "@workforces/protocol";
import { ApiError } from "../api";
import { t } from "../i18n";

/** Quanto o salvar espera o escritório antes de dizer que não conseguiu avisar. */
export const OFFICE_TIMEOUT_MS = 10_000;

export type SaveResult = "saved" | "office-refused" | "office-unreachable" | "invalid";

export interface SaveDeps {
  setProfile(appearance: Appearance): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Manda ao escritório aberto; null fora de um escritório. */
  putOffice: ((appearance: Appearance) => Promise<void>) | null;
}

/** O que a tela mostra quando não deu tudo certo. */
export const saveMessage = (result: Exclude<SaveResult, "saved">): string => t(`cz.save.${result}`);

/** Grava no perfil local e, dentro de um escritório, manda a ele. Nunca lança. */
export async function saveAppearance(appearance: Appearance, deps: SaveDeps): Promise<SaveResult> {
  try {
    const saved = await deps.setProfile(appearance);
    if (!saved.ok) return "invalid";
  } catch {
    return "invalid";
  }
  if (!deps.putOffice) return "saved";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Sem resposta em OFFICE_TIMEOUT_MS, a tela não espera mais: o perfil já está salvo. O pedido pode ainda chegar depois, e tudo bem.
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("o escritório não respondeu")), OFFICE_TIMEOUT_MS);
    });
    await Promise.race([deps.putOffice(appearance), timeout]);
    return "saved";
  } catch (error) {
    // 400: o catálogo do escritório não aceita esta aparência; 404: o escritório é de antes da aparência no servidor.
    return error instanceof ApiError && (error.status === 400 || error.status === 404) ? "office-refused" : "office-unreachable";
  } finally {
    clearTimeout(timer);
  }
}
