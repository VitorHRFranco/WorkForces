import { translate, type Lang } from "@workforces/protocol";
import type { DiscordActivity, DiscordIpc } from "./ipc.js";

/** No máximo uma mudança no perfil a cada tanto: agentes trocam de estado toda hora, e o Discord limita os pedidos. */
export const GAP_MS = 15_000;
/** De quanto em quanto procurar um Discord que não está aberto. */
export const RETRY_MS = 30_000;
/** Voltar ao mesmo escritório antes disto (uma queda de rede) não recomeça o tempo do perfil. */
export const REJOIN_MS = 60_000;
/** O aplicativo "WorkForces" no Discord. É público: qualquer um o vê, e ele não dá acesso a nada. */
export const DISCORD_CLIENT_ID = "1586930752820355175";
/** O nome do logo no aplicativo do Discord. */
const LOGO = "logo";
const SITE: Record<Lang, string> = {
  en: "https://vitorhrfranco.github.io/WorkForces/",
  "pt-BR": "https://vitorhrfranco.github.io/WorkForces/pt/",
};

export interface PresenceState {
  /** A preferência "Mostrar no Discord". */
  on: boolean;
  /** O escritório em que a pessoa está, só para saber se trocou: nunca é mostrado. */
  office: string | null;
  /** Quantos agentes dela estão trabalhando. */
  working: number;
  lang: Lang;
}

/**
 * O que o perfil mostra (#161). O perfil é público: só entra aqui o que não diz nada do trabalho, nunca o nome do escritório,
 * de colegas, de agentes ou de projetos.
 */
export function activityOf(at: { since: number; working: number }, lang: Lang): DiscordActivity {
  return {
    details: translate(lang, "discord.inOffice"),
    ...(at.working > 0 ? { state: translate(lang, at.working === 1 ? "discord.workingOne" : "discord.workingMany", { count: at.working }) } : {}),
    timestamps: { start: Math.floor(at.since / 1000) },
    assets: { large_image: LOGO, large_text: "WorkForces" },
    buttons: [{ label: translate(lang, "discord.site"), url: SITE[lang] }],
  };
}

type Link = Pick<DiscordIpc, "connect" | "send" | "close">;

/** Quando mostrar no perfil do Discord (#161): só ligado e dentro de um escritório. Sem o Discord aberto, espera por ele calado. */
export class DiscordPresence {
  private state: PresenceState | null = null;
  private visit: { office: string; since: number; leftAt: number | null } | null = null;
  private link: Link | null = null;
  private ready = false;
  /** O que o perfil mostra agora. */
  private shown: string | null = null;
  private sentAt = Number.NEGATIVE_INFINITY;
  private sending: ReturnType<typeof setTimeout> | null = null;
  private retrying: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(private readonly deps: { open(onClose: () => void): Link; now(): number; gapMs?: number; retryMs?: number }) {}

  update(state: PresenceState): void {
    if (this.stopped) return;
    this.state = state;
    this.follow(state.office);
    if (!state.on || state.office === null) this.hide();
    else if (this.ready) this.show();
    else if (this.link === null && this.retrying === null) this.connect();
  }

  /** O app está fechando. */
  stop(): void {
    this.stopped = true;
    this.hide();
  }

  private follow(office: string | null): void {
    const now = this.deps.now();
    if (office === null) {
      if (this.visit) this.visit.leftAt ??= now;
      return;
    }
    const back = this.visit?.office === office && (this.visit.leftAt === null || now - this.visit.leftAt <= REJOIN_MS);
    this.visit = { office, since: back ? this.visit!.since : now, leftAt: null };
  }

  private connect(): void {
    const link: Link = this.deps.open(() => this.lost(link));
    this.link = link;
    void link.connect().then((ok) => {
      if (this.link !== link) return;
      if (!ok) return this.lost(link);
      this.ready = true;
      this.show();
    });
  }

  /** Não há Discord, ou ele fechou: procura de novo daqui a pouco. */
  private lost(link: Link): void {
    if (this.link !== link) return;
    this.reset();
    this.retrying = setTimeout(() => {
      this.retrying = null;
      this.connect();
    }, this.deps.retryMs ?? RETRY_MS);
  }

  private show(): void {
    if (!this.state || !this.visit || this.sending !== null) return;
    const activity = activityOf({ since: this.visit.since, working: this.state.working }, this.state.lang);
    const text = JSON.stringify(activity);
    if (text === this.shown) return;
    const wait = this.sentAt + (this.deps.gapMs ?? GAP_MS) - this.deps.now();
    if (wait > 0) {
      this.sending = setTimeout(() => {
        this.sending = null;
        this.show();
      }, wait);
      return;
    }
    this.sentAt = this.deps.now();
    this.shown = text;
    this.link?.send(activity);
  }

  private hide(): void {
    const { link, shown } = this;
    this.reset();
    if (shown !== null) link?.send(null);
    link?.close();
  }

  private reset(): void {
    if (this.sending !== null) clearTimeout(this.sending);
    if (this.retrying !== null) clearTimeout(this.retrying);
    this.sending = this.retrying = null;
    this.link = null;
    this.ready = false;
    this.shown = null;
  }
}
