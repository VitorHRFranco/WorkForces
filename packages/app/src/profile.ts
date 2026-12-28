import { readFileSync } from "node:fs";
import { DEFAULT_MUSIC, compareVersions, isLang, parseAppearance, parseDeskStyle, parseRobotStyle, parseVoicePrefs, USER_NAME_PATTERN, type Appearance, type DeskStyle, type Lang, type RobotStyle, type SoundPrefs, type VoicePrefs } from "@workforces/protocol";
import { writeFileAtomic } from "./atomic-write.js";

const DEFAULT_SOUNDS: SoundPrefs = { on: true, volume: 0.5 };
const VERSION = /^\d+\.\d+\.\d+(-|$)/;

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
  private write(field: "appearance" | "deskStyle" | "robotStyle" | "name" | "language" | "firewallAskedFor" | "agentAlerts" | "sounds" | "music" | "voice" | "animations" | "gpu" | "zoom" | "newsSeen" | "sharePrs" | "discord", value: unknown): void {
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

  /** Mostrar aos colegas os PRs dos agentes (#120): só se a pessoa ligou. */
  sharePrs(): boolean {
    return this.read().sharePrs === true;
  }

  setSharePrs(on: boolean): void {
    this.write("sharePrs", on);
  }

  /** Mostrar no perfil do Discord que a pessoa está no WorkForces (#161): só se ela disse que sim. */
  discord(): boolean {
    return this.read().discord === true;
  }

  /** Ela já escolheu, ou já viu a pergunta: o app não pergunta de novo. */
  discordChosen(): boolean {
    return typeof this.read().discord === "boolean";
  }

  setDiscord(on: boolean): void {
    this.write("discord", on);
  }

  /** Animações da interface (#81): ligadas a não ser que a pessoa tenha desligado (é do app, não do Windows). */
  animations(): boolean {
    return this.read().animations !== false;
  }

  setAnimations(on: boolean): void {
    this.write("animations", on);
  }

  /** Aceleração por GPU (#94): ligada a não ser que a pessoa tenha desligado. O app só a lê ao abrir. */
  gpu(): boolean {
    return this.read().gpu !== false;
  }

  setGpu(on: boolean): void {
    this.write("gpu", on);
  }

  /** O zoom do escritório (#138): de 1 a 4; ausente ou estranho, 2, o normal. */
  zoom(): number {
    const zoom = this.read().zoom;
    return typeof zoom === "number" && zoom >= 1 && zoom <= 4 ? zoom : 2;
  }

  setZoom(zoom: number): void {
    this.write("zoom", Math.round(zoom * 100) / 100);
  }

  /** Sons de interface (#65): ligados por padrão, volume de 0 a 1 (padrão 0,5). */
  sounds(): SoundPrefs {
    return this.soundPrefs("sounds", DEFAULT_SOUNDS);
  }

  setSounds(prefs: SoundPrefs): void {
    this.setSoundPrefs("sounds", prefs, DEFAULT_SOUNDS);
  }

  /** A música do lounge (#125): ligada por padrão, com o volume de `DEFAULT_MUSIC`. */
  music(): SoundPrefs {
    return this.soundPrefs("music", DEFAULT_MUSIC);
  }

  setMusic(prefs: SoundPrefs): void {
    this.setSoundPrefs("music", prefs, DEFAULT_MUSIC);
  }

  /** O que falta ou não vale cai no padrão, campo a campo. */
  private soundPrefs(field: "sounds" | "music", fallback: SoundPrefs): SoundPrefs {
    const value = this.read()[field];
    if (typeof value !== "object" || value === null || Array.isArray(value)) return { ...fallback };
    const raw = value as Record<string, unknown>;
    const on = typeof raw.on === "boolean" ? raw.on : fallback.on;
    const volume = typeof raw.volume === "number" && Number.isFinite(raw.volume) && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : fallback.volume;
    return { on, volume };
  }

  private setSoundPrefs(field: "sounds" | "music", prefs: SoundPrefs, fallback: SoundPrefs): void {
    const volume = Number.isFinite(prefs.volume) ? Math.min(1, Math.max(0, prefs.volume)) : fallback.volume;
    this.write(field, { on: prefs.on, volume });
  }

  /** A conversa por voz (#89): o que falta ou não vale cai no padrão, campo a campo. */
  voice(): VoicePrefs {
    return parseVoicePrefs(this.read().voice);
  }

  setVoice(prefs: VoicePrefs): void {
    this.write("voice", parseVoicePrefs(prefs));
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

  /** A última versão cujas novidades a pessoa fechou (#137); ausente ou estranha, null. */
  newsSeen(): string | null {
    const value = this.read().newsSeen;
    return typeof value === "string" && VERSION.test(value) ? value : null;
  }

  /** Nunca diminui: voltar para uma versão antiga não faz as novidades aparecerem de novo. */
  setNewsSeen(version: string): void {
    const seen = this.newsSeen();
    if (seen === null || compareVersions(version, seen) > 0) this.write("newsSeen", version);
  }
}
