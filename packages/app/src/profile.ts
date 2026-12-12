import { readFileSync } from "node:fs";
import { isLang, parseAppearance, parseDeskStyle, parseRobotStyle, USER_NAME_PATTERN, type Appearance, type DeskStyle, type Lang, type RobotStyle } from "@workforces/protocol";
import { writeFileAtomic } from "./atomic-write.js";

/** O perfil local do app: uma aparência e um nome, que valem para todos os escritórios, e o idioma escolhido (#39). */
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
  private write(field: "appearance" | "deskStyle" | "robotStyle" | "name" | "language" | "firewallAskedFor" | "agentAlerts", value: unknown): void {
    writeFileAtomic(this.file, JSON.stringify({ ...this.read(), [field]: value }));
  }

  /** A aparência guardada; arquivo ausente, quebrado ou inválido dá null. */
  appearance(): Appearance | null {
    return parseAppearance(this.read().appearance);
  }

  setAppearance(appearance: Appearance): void {
    this.write("appearance", appearance);
  }

  /** O estilo da mesa guardado (#63); ausente, quebrado ou de um app mais novo (cor que este não conhece) dá null. */
  deskStyle(): DeskStyle | null {
    return parseDeskStyle(this.read().deskStyle);
  }

  setDeskStyle(style: DeskStyle): void {
    this.write("deskStyle", style);
  }

  /** O estilo do robô guardado (#75); ausente, quebrado ou de um app mais novo (cor ou acessório que este não conhece) dá null. */
  robotStyle(): RobotStyle | null {
    return parseRobotStyle(this.read().robotStyle);
  }

  setRobotStyle(style: RobotStyle): void {
    this.write("robotStyle", style);
  }

  /** O nome guardado (o da conta em todo escritório); ausente ou fora da regra do nome (editado à mão) dá null. */
  name(): string | null {
    const value = this.read().name;
    return typeof value === "string" && USER_NAME_PATTERN.test(value) ? value : null;
  }

  setName(name: string): void {
    this.write("name", name);
  }

  /** Avisos dos agentes (#72): ligados a não ser que a pessoa tenha desligado. */
  agentAlerts(): boolean {
    return this.read().agentAlerts !== false;
  }

  setAgentAlerts(on: boolean): void {
    this.write("agentAlerts", on);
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
