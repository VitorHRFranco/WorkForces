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
    version: "0.5.0",
    items: [
      {
        title: { "pt-BR": "Compartilhar a tela", en: "Screen sharing" },
        text: {
          "pt-BR": "Na sala de reunião ou na sua mesa, mostre uma janela ou a tela inteira. Só quem está ali com você vê.",
          en: "In the meeting room or at your desk, show a window or the whole screen. Only the people there with you see it.",
        },
      },
      {
        title: { "pt-BR": "Reunião fechada", en: "Closed meetings" },
        text: {
          "pt-BR": "Inicie a reunião, convide e feche a sala: ninguém de fora ouve nem entra. Quem não tem convite bate na porta.",
          en: "Start a meeting, invite people and close the room: nobody outside hears or comes in. Without an invite, knock on the door.",
        },
      },
      {
        title: { "pt-BR": "Reuniões marcadas", en: "Scheduled meetings" },
        text: {
          "pt-BR": "Em “Escritório” → “Reuniões”, escolha dia, hora e convidados. O app avisa 5 minutos antes e na hora.",
          en: "In “Office” → “Meetings”, set the day, time and guests. The app reminds you 5 minutes before and at the start.",
        },
      },
      {
        title: { "pt-BR": "Quadro branco", en: "Whiteboard" },
        text: {
          "pt-BR": "Clique no quadro da sala de reunião para colar post-its e desenhar. Todos na sala veem e editam juntos.",
          en: "Click the board in the meeting room to add sticky notes and draw. Everyone in the room sees and edits it together.",
        },
      },
      {
        title: { "pt-BR": "PR do agente em cima do robô", en: "Your agent's PR above the robot" },
        text: {
          "pt-BR": "Veja o número do PR e o CI, e junte com o botão direito. Quando o CI termina, o app avisa. Precisa do GitHub CLI.",
          en: "See the PR number and its CI, and right-click to merge. The app tells you when the CI ends. It needs the GitHub CLI.",
        },
      },
      {
        title: { "pt-BR": "Zoom no mapa", en: "Map zoom" },
        text: {
          "pt-BR": "Use a roda do mouse para aproximar e afastar, e arraste para olhar em volta. A tecla 0 volta ao normal.",
          en: "Use the mouse wheel to zoom in and out, and drag to look around. Press 0 to go back to normal.",
        },
      },
    ],
  },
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
  {
    version: "0.3.0",
    items: [
      {
        title: { "pt-BR": "Voz", en: "Voice" },
        text: {
          "pt-BR": "Chegue perto de alguém e segure V para falar. O som cai com a distância, e a voz nunca é gravada.",
          en: "Walk up to someone and hold V to talk. The sound fades with distance, and voice is never recorded.",
        },
      },
      {
        title: { "pt-BR": "Redução de ruído", en: "Noise reduction" },
        text: {
          "pt-BR": "Diminui o barulho de fundo do seu microfone, como o de um ventilador. Vem ligada e roda no seu computador.",
          en: "Lowers the background noise in your microphone, such as a fan. It is on by default and runs on your computer.",
        },
      },
      {
        title: { "pt-BR": "Cota da IA no robô", en: "AI quota on the robot" },
        text: {
          "pt-BR": "Passe o mouse num robô seu para ver quanto resta da cota do Claude, do Codex ou do Gemini. Só você vê.",
          en: "Hover over one of your robots to see how much is left of your Claude, Codex or Gemini quota. Only you can see it.",
        },
      },
      {
        title: { "pt-BR": "Terminal mais rápido", en: "Faster terminal" },
        text: {
          "pt-BR": "Em “Meus agentes”, a letra aparece logo depois da tecla, e a tela rola com mais fluidez.",
          en: "In “My agents”, letters show up right after you press the key, and the screen scrolls more smoothly.",
        },
      },
      {
        title: { "pt-BR": "Cores no chat", en: "Chat colors" },
        text: {
          "pt-BR": "Cada pessoa tem a sua cor, e as menções ficaram em lilás.",
          en: "Each person has their own color, and mentions are now lilac.",
        },
      },
      {
        title: { "pt-BR": "Configurações em abas", en: "Settings in tabs" },
        text: {
          "pt-BR": "Geral, Gráficos e Sons, cada um na sua aba.",
          en: "General, Graphics and Sounds, each in its own tab.",
        },
      },
    ],
  },
  {
    version: "0.2.0",
    items: [
      {
        title: { "pt-BR": "Permitir uso de IA", en: "Allow AI use" },
        text: {
          "pt-BR": "Em “Meus agentes”, um clique deixa quem está na sua mesa digitar naquele agente. Outro clique tira.",
          en: "In “My agents”, one click lets someone at your desk type in that agent. Another click takes it back.",
        },
      },
      {
        title: { "pt-BR": "Terminal do tamanho certo", en: "A terminal that fits" },
        text: {
          "pt-BR": "A tela do agente enche o painel com uma letra legível, também em janelas pequenas.",
          en: "The agent's screen fills the panel with readable text, in small windows too.",
        },
      },
      {
        title: { "pt-BR": "Tela mais fluida", en: "Smoother screen" },
        text: {
          "pt-BR": "A tela do agente acompanha o que ele escreve, mesmo quando ele não para de escrever.",
          en: "The agent's screen keeps up with what it writes, even when it never stops writing.",
        },
      },
      {
        title: { "pt-BR": "“Chamar agente” corrigido", en: "“Call agent” fixed" },
        text: {
          "pt-BR": "Ele não recusa mais dizendo que há 5 agentes abertos quando são só 2 ou 3.",
          en: "It no longer refuses by saying 5 agents are open when there are only 2 or 3.",
        },
      },
    ],
  },
];

/** Quantas versões o popup oferece, contando a atual: um botão para cada. */
export const NEWS_LIMIT = 5;

/** A última versão que não guardava no perfil a versão vista: quem já tem perfil e não tem esse campo vem dela. */
export const NEWS_BEFORE = "0.4.1";

/** Só os três números contam: a "0.5.0-ci" vale "0.5.0". */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((version) => version.split("-")[0]!.split(".").map(Number));
  return x![0]! - y![0]! || x![1]! - y![1]! || x![2]! - y![2]!;
}

/** As últimas até `current`, da mais nova para a mais antiga, no máximo NEWS_LIMIT. */
export function latestNews(list: readonly NewsRelease[], current: string): NewsRelease[] {
  return list.filter(({ version }) => compareVersions(version, current) <= 0).slice(0, NEWS_LIMIT);
}
