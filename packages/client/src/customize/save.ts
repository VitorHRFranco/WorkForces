import type { Appearance, DeskStyle, RobotStyle } from "@workforces/protocol";
import { ApiError } from "../api";
import { t } from "../i18n";

/** Quanto o salvar espera o escritório antes de dizer que não conseguiu avisar. */
export const OFFICE_TIMEOUT_MS = 10_000;

export type SaveResult = "saved" | "office-refused" | "office-unreachable" | "invalid" | "name-taken";

/** O que o Personalizar salva: o personagem, o nome, o estilo da mesa e o do robô, todos do perfil e válidos em todo escritório. */
export interface ProfileInput {
  appearance: Appearance;
  name: string;
  /** O estilo da mesa (#63); ausente quando a pessoa não mexeu na aba Mesa (quem nunca escolheu segue sem estilo). */
  deskStyle?: DeskStyle;
  /** O estilo do robô (#75); ausente quando a pessoa não mexeu na aba Robô (quem nunca escolheu segue sem estilo). */
  robotStyle?: RobotStyle;
}

export interface SaveDeps {
  setProfile(appearance: Appearance): Promise<{ ok: true } | { ok: false; error: string }>;
  setName(name: string): Promise<{ ok: true } | { ok: false; error: string }>;
  setDeskStyle?(style: DeskStyle): Promise<{ ok: true } | { ok: false; error: string }>;
  setRobotStyle?(style: RobotStyle): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Manda ao escritório aberto (a aparência e depois o nome; rejeita com o erro do pedido que falhou); null fora de um escritório. */
  putOffice: ((input: ProfileInput) => Promise<void>) | null;
}

/** O que a tela mostra quando não deu tudo certo; `old` é o nome que continua valendo no escritório (name-taken). */
export const saveMessage = (result: Exclude<SaveResult, "saved">, vars: { old: string } = { old: "" }): string => t(`cz.save.${result}`, vars);

/** Grava no perfil e, dentro de um escritório, manda a ele. Nunca lança. */
export async function saveProfile(input: ProfileInput, deps: SaveDeps): Promise<SaveResult> {
  try {
    const saved = await deps.setProfile(input.appearance);
    if (!saved.ok) return "invalid";
    const named = await deps.setName(input.name);
    if (!named.ok) return "invalid";
    if (input.deskStyle && deps.setDeskStyle) {
      const styled = await deps.setDeskStyle(input.deskStyle);
      if (!styled.ok) return "invalid";
    }
    if (input.robotStyle && deps.setRobotStyle) {
      const robotStyled = await deps.setRobotStyle(input.robotStyle);
      if (!robotStyled.ok) return "invalid";
    }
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
    await Promise.race([deps.putOffice(input), timeout]);
    return "saved";
  } catch (error) {
    // 409: o nome é de outra pessoa neste escritório (o perfil fica com o novo; aqui vale o de antes).
    if (error instanceof ApiError && error.status === 409) return "name-taken";
    // 400: o catálogo do escritório não aceita esta aparência; 404: o escritório é de antes da aparência no servidor.
    return error instanceof ApiError && (error.status === 400 || error.status === 404) ? "office-refused" : "office-unreachable";
  } finally {
    clearTimeout(timer);
  }
}
