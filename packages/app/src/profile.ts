import { readFileSync } from "node:fs";
import { isLang, parseAppearance, type Appearance, type Lang } from "@workforces/protocol";
import { writeFileAtomic } from "./atomic-write.js";

/** O perfil local do app: uma aparência só, que vale para todos os escritórios, e o idioma escolhido (#39). */
export class ProfileStore {
  constructor(private readonly file: string) {}

  /** O arquivo como objeto; ausente ou quebrado dá vazio. */
  private read(): Record<string, unknown> {
    try {
      const data: unknown = JSON.parse(readFileSync(this.file, "utf8"));
      return typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  /** Grava um campo sem apagar os outros (a aparência e o idioma moram no mesmo arquivo). */
  private write(field: "appearance" | "language" | "firewallAskedFor", value: unknown): void {
    writeFileAtomic(this.file, JSON.stringify({ ...this.read(), [field]: value }));
  }

  /** A aparência guardada; arquivo ausente, quebrado ou inválido dá null. */
  appearance(): Appearance | null {
    return parseAppearance(this.read().appearance);
  }

  setAppearance(appearance: Appearance): void {
    this.write("appearance", appearance);
  }

  /** O idioma escolhido; sem escolha (ou um valor que não é idioma), null: o app segue o Windows. */
  language(): Lang | null {
    const value = this.read().language;
    return isLang(value) ? value : null;
  }

  setLanguage(lang: Lang): void {
    this.write("language", lang);
  }

  /** O caminho do `node.exe` para o qual o Windows já perguntou do Firewall; null se nunca. */
  firewallAskedFor(): string | null {
    const value = this.read().firewallAskedFor;
    return typeof value === "string" ? value : null;
  }

  setFirewallAskedFor(node: string): void {
    this.write("firewallAskedFor", node);
  }
}
