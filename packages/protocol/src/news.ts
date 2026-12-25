import type { Lang } from "./i18n/index.js";

/** Uma novidade: o título (até 40 letras) e uma frase (até 140). */
export interface NewsItem {
  title: Record<Lang, string>;
  text: Record<Lang, string>;
}

/** As novidades de uma versão, até 6. */
export interface NewsRelease {
  version: string;
  items: readonly NewsItem[];
}

/**
 * O que mudou em cada versão (#137), da mais nova para a mais antiga. Vai dentro do app, para aparecer sem internet: é uma
 * versão curta das notas da release. Nenhuma versão sai sem as suas (o teste confere).
 */
export const NEWS: readonly NewsRelease[] = [
  {
    version: "0.4.1",
    items: [
      {
        title: { "pt-BR": "WorkForces Server para Linux ARM64", en: "WorkForces Server for Linux ARM64" },
        text: {
          "pt-BR": "Hospede o escritório num Raspberry Pi com sistema de 64 bits ou numa VM ARM na nuvem.",
          en: "Host the office on a Raspberry Pi with a 64-bit system or on an ARM cloud VM.",
        },
      },
      {
        title: { "pt-BR": "“Hospedar WAN” em mais roteadores", en: "“Host WAN” on more routers" },
        text: {
          "pt-BR": "Se o roteador não abrir a porta por UPnP, o app tenta também por PCP e NAT-PMP.",
          en: "If the router doesn't open the port via UPnP, the app also tries PCP and NAT-PMP.",
        },
      },
    ],
  },
  {
    version: "0.4.0",
    items: [
      {
        title: { "pt-BR": "Modo Ocupado", en: "Busy mode" },
        text: {
          "pt-BR": "Para reuniões: ninguém ouve você nem consegue chamar, e as notificações ficam em silêncio até você voltar.",
          en: "For meetings: nobody can hear or call you, and notifications stay quiet until you are back.",
        },
      },
      {
        title: { "pt-BR": "Mesa como bolha de privacidade", en: "Your desk as a privacy bubble" },
        text: {
          "pt-BR": "De perto, a área da mesa aparece no chão: verde se aberta, vermelha se fechada. Fechada, ninguém de fora ouve nem entra.",
          en: "Up close, a desk's area shows on the floor: green when open, red when closed. While it is closed, nobody outside can hear or come in.",
        },
      },
      {
        title: { "pt-BR": "Recado na mesa", en: "Note on your desk" },
        text: {
          "pt-BR": "O recado aparece num post-it na sua mesa enquanto você está Ausente ou Ocupado e some sozinho quando você volta.",
          en: "Your note shows as a sticky note on your desk while you are Away or Busy, and disappears on its own when you are back.",
        },
      },
      {
        title: { "pt-BR": "Cutucar", en: "Nudge" },
        text: {
          "pt-BR": "Clique numa pessoa no mapa, ou no botão da mão em “N online”, para chamar quem está fora do app, mesmo com o som mutado.",
          en: "Click a person on the map, or the hand button in “N online”, to call someone who is away from the app, even if they muted the sound.",
        },
      },
      {
        title: { "pt-BR": "Ausente é automático", en: "Away is automatic" },
        text: {
          "pt-BR": "Você fica Ausente ao minimizar o app, ao fechá-lo na bandeja ou depois de 5 minutos sem mexer nele.",
          en: "You become Away when you minimize the app, close it to the tray or don't touch it for 5 minutes.",
        },
      },
      {
        title: { "pt-BR": "Mesas vizinhas não se ouvem mais", en: "Nearby desks no longer hear each other" },
        text: {
          "pt-BR": "Para conversar, chegue perto da mesa da pessoa.",
          en: "To talk, walk up to the person's desk.",
        },
      },
    ],
  },
  {
    version: "0.3.1",
    items: [
      {
        title: { "pt-BR": "Faixa de atualização", en: "Update bar" },
        text: {
          "pt-BR": "Quando uma versão nova é baixada, uma faixa amarela aparece no topo do app. Clique em “Atualizar” para reiniciar nela.",
          en: "When a new version is downloaded, a yellow bar shows up at the top of the app. Click “Update” to restart into it.",
        },
      },
    ],
  },
];

/** Quantas versões cabem no popup, contando a atual. */
export const NEWS_LIMIT = 3;

/** A última versão que não guardava no perfil a versão vista: quem já tem perfil e não tem esse campo vem dela. */
export const NEWS_BEFORE = "0.4.1";

/** Só os três números contam: a "0.5.0-ci" vale "0.5.0". */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((version) => version.split("-")[0]!.split(".").map(Number));
  return x![0]! - y![0]! || x![1]! - y![1]! || x![2]! - y![2]!;
}

/** As maiores que `since` (null: sem mínimo) e até `current`, no máximo NEWS_LIMIT. `more`: ficou alguma de fora. */
export function newsSince(list: readonly NewsRelease[], since: string | null, current: string): { shown: NewsRelease[]; more: boolean } {
  const fresh = list.filter(({ version }) => compareVersions(version, current) <= 0 && (since === null || compareVersions(version, since) > 0));
  return { shown: fresh.slice(0, NEWS_LIMIT), more: fresh.length > NEWS_LIMIT };
}
