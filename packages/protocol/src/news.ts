import type { Lang } from "./i18n/index.js";

/** Uma mudança: o título (até 40 letras) e uma ou duas frases (até 140). */
export interface NewsItem {
  title: Record<Lang, string>;
  text: Record<Lang, string>;
}

/** O que mudou numa versão, até 6 de cada: `items`, as coisas novas, e `fixes`, as melhorias e correções (#154). */
export interface NewsRelease {
  version: string;
  items: readonly NewsItem[];
  fixes: readonly NewsItem[];
}

/**
 * O que mudou em cada versão (#137), da mais nova para a mais antiga. Vai dentro do app, para aparecer sem internet: é uma
 * versão curta das notas da release. Nenhuma versão sai sem as suas (o teste confere).
 */
export const NEWS: readonly NewsRelease[] = [
  {
    version: "0.7.0",
    items: [
      {
        title: { "pt-BR": "Em foco", en: "Focusing" },
        text: {
          "pt-BR": "Em “Escritório” → status, trabalhe sem cutucadas nem convites por 25 min, 50 min ou sem limite. Seus agentes continuam avisando.",
          en: "In “Office” → status, work without nudges or invites for 25 min, 50 min or with no limit. Your agents still alert you.",
        },
      },
      {
        title: { "pt-BR": "Números do escritório", en: "Office stats" },
        text: {
          "pt-BR": "Clique no painel de gráficos da parede e veja as horas dos agentes, as conversas e as reuniões de hoje, de 7 dias ou de sempre.",
          en: "Click the chart panel on the wall to see agent hours, conversations and meetings for today, the last 7 days or all time.",
        },
      },
      {
        title: { "pt-BR": "Rolar e clicar no terminal", en: "Scroll and click in the terminal" },
        text: {
          "pt-BR": "A roda e o clique do mouse chegam ao agente. Vale também para o colega a quem você deu permissão.",
          en: "The mouse wheel and clicks reach the agent. It works for the colleague you allowed, too.",
        },
      },
      {
        title: { "pt-BR": "Copiar do terminal", en: "Copy from the terminal" },
        text: {
          "pt-BR": "Selecionar um texto já copia. Ctrl+C com texto selecionado copia e, sem seleção, interrompe o agente, como antes.",
          en: "Selecting text copies it. Ctrl+C copies when text is selected and, with no selection, interrupts the agent as before.",
        },
      },
      {
        title: { "pt-BR": "Linhas mudadas no Histórico", en: "Changed lines in History" },
        text: {
          "pt-BR": "Ao lado de cada período de trabalho do agente, quantas linhas do projeto entraram e saíram, como +120 −34.",
          en: "Next to each of the agent's working periods, see how many project lines were added and removed, like +120 −34.",
        },
      },
      {
        title: { "pt-BR": "Quem usou o seu agente", en: "Who used your agent" },
        text: {
          "pt-BR": "O Histórico mostra o personagem do colega que digitou ou clicou no seu agente em cada período.",
          en: "History shows the character of the colleague who typed or clicked in your agent in each period.",
        },
      },
    ],
    fixes: [
      {
        title: { "pt-BR": "Terminal maior", en: "A bigger terminal" },
        text: {
          "pt-BR": "Em “Meus agentes”, o Permitir e a cota da IA subiram para o topo, e o terminal ganhou o espaço.",
          en: "In “My agents”, Allow and the AI quota moved to the top, and the terminal got the space.",
        },
      },
      {
        title: { "pt-BR": "Símbolos do terminal", en: "Terminal symbols" },
        text: {
          "pt-BR": "As bordas, setas e caixas que as IAs desenham aparecem inteiras e do tamanho certo.",
          en: "The borders, arrows and boxes that AIs draw now show up whole and at the right size.",
        },
      },
      {
        title: { "pt-BR": "Trabalhando ou parado", en: "Working or idle" },
        text: {
          "pt-BR": "O Codex e o Antigravity não aparecem mais como parados quando estão trabalhando sem mexer na tela.",
          en: "Codex and Antigravity no longer show as idle while they work without changing the screen.",
        },
      },
      {
        title: { "pt-BR": "Botão do status", en: "Status button" },
        text: {
          "pt-BR": "Com o terminal aberto numa janela menor, a barra da voz não cobre mais o botão do status no menu “Escritório”.",
          en: "With the terminal open in a smaller window, the voice bar no longer covers the status button in the “Office” menu.",
        },
      },
    ],
  },
  {
    version: "0.6.3",
    items: [
      {
        title: { "pt-BR": "Aviso de versão nova na hora", en: "New versions, right away" },
        text: {
          "pt-BR": "Quando sair uma versão, uma barra no topo avisa e mostra o download. Depois, “Atualizar” instala e reabre o app.",
          en: "When a version is out, a bar at the top tells you and shows the download. Then “Update” installs it and reopens the app.",
        },
      },
    ],
    fixes: [
      {
        title: { "pt-BR": "Procura versões mais vezes", en: "Checks for versions more often" },
        text: {
          "pt-BR": "O app procura versões novas a cada 15 minutos, e não mais a cada 6 horas, também dentro do escritório.",
          en: "The app looks for new versions every 15 minutes instead of every 6 hours, in the office too.",
        },
      },
    ],
  },
  {
    version: "0.6.2",
    items: [
      {
        title: { "pt-BR": "Expulsar pela mesa", en: "Kick from the desk" },
        text: {
          "pt-BR": "O dono e os admins clicam com o botão direito na mesa de alguém para expulsar ou banir, mesmo com a pessoa fora.",
          en: "The owner and admins right-click someone's desk to kick or ban them, even when that person isn't in the office.",
        },
      },
      {
        title: { "pt-BR": "Apagar o escritório", en: "Remove your office" },
        text: {
          "pt-BR": "Em “Meu escritório”, “Apagar escritório” tira tudo deste computador, e você pode criar outro do zero.",
          en: "In “My office”, “Remove office” clears everything from this computer, and you can create another one from scratch.",
        },
      },
    ],
    fixes: [
      {
        title: { "pt-BR": "Trocar para uma planta menor", en: "Moving to a smaller floor plan" },
        text: {
          "pt-BR": "Quando nem todos cabem na planta nova, o aviso explica como liberar uma mesa.",
          en: "When not everyone fits in the new plan, the message explains how to free a desk.",
        },
      },
    ],
  },
  {
    version: "0.6.1",
    items: [
      {
        title: { "pt-BR": "WorkForces no seu Discord", en: "WorkForces on your Discord" },
        text: {
          "pt-BR": "Seu perfil pode mostrar que você está no WorkForces, sem nomes. Com o Discord aberto, o app pergunta uma vez ao entrar no escritório.",
          en: "Your profile can show that you are in WorkForces, with no names. With Discord open, the app asks once when you join an office.",
        },
      },
    ],
    fixes: [],
  },
  {
    version: "0.6.0",
    items: [
      {
        title: { "pt-BR": "Plantas prontas", en: "Ready-made floor plans" },
        text: {
          "pt-BR": "Escolha a planta, o visual e o piso ao criar o escritório, ou troque depois em “Meu escritório” → “Configurar”.",
          en: "Choose the plan, the look and the floor when you create an office, or change them later in “My office” → “Configure”.",
        },
      },
      {
        title: { "pt-BR": "Decorar o escritório", en: "Decorate the office" },
        text: {
          "pt-BR": "Em “Escritório” → “Decorar”, o dono e os admins colocam, giram e trocam os móveis. Ao salvar, todos veem na hora.",
          en: "In “Office” → “Decorate”, the owner and admins place, turn and swap furniture. Once saved, everyone sees it right away.",
        },
      },
      {
        title: { "pt-BR": "Mais opções para o personagem", en: "More options for your character" },
        text: {
          "pt-BR": "Cor dos olhos, 18 cabelos, roupas, chapéus, peças de festa e 23 outfits prontos, em “Personalizar”.",
          en: "Eye colors, 18 hairstyles, clothes, hats, holiday pieces and 23 ready-made outfits, in “Customize”.",
        },
      },
      {
        title: { "pt-BR": "Música no lounge", en: "Music in the lounge" },
        text: {
          "pt-BR": "Entre no lounge para ouvir. Clique no aparelho de som para ver qual é a faixa e trocá-la para todos ali.",
          en: "Walk into the lounge to listen. Click the music player to see the track and change it for everyone there.",
        },
      },
      {
        title: { "pt-BR": "A TV conduz a reunião", en: "The TV runs the meeting" },
        text: {
          "pt-BR": "Clique na TV da sala para iniciar a reunião, convidar e fechar a sala. Com reunião, ela fica ligada.",
          en: "Click the TV in the meeting room to start the meeting, invite people and close the room. It stays on during meetings.",
        },
      },
      {
        title: { "pt-BR": "Plantas e enfeites na mesa", en: "Plants and decorations on your desk" },
        text: {
          "pt-BR": "Cinco plantas em vasinhos e doze enfeites para pôr ao lado do notebook, em “Personalizar” → “Mesa”.",
          en: "Five small potted plants and twelve decorations to put next to your laptop, in “Customize” → “Desk”.",
        },
      },
    ],
    fixes: [
      {
        title: { "pt-BR": "Todos precisam da 0.6.0", en: "Everyone needs 0.6.0" },
        text: {
          "pt-BR": "Quem está na 0.5.0 não entra num escritório da 0.6.0, nem o contrário. Atualize também o servidor dedicado.",
          en: "People on 0.5.0 can't enter a 0.6.0 office, or the other way around. Update your dedicated server too.",
        },
      },
      {
        title: { "pt-BR": "Cutucar com a mão", en: "Nudge with a hand" },
        text: {
          "pt-BR": "Ao passar o mouse em uma pessoa no mapa, o cursor vira uma mão apontando, com o nome dela ao lado.",
          en: "When you hover over someone on the map, the cursor becomes a pointing hand, with their name next to it.",
        },
      },
      {
        title: { "pt-BR": "Quem cria já é o dono", en: "Whoever creates it is the owner" },
        text: {
          "pt-BR": "Quem cria um escritório passa a ser o dono já na primeira vez que entra.",
          en: "Whoever creates an office becomes its owner the first time they go in.",
        },
      },
      {
        title: { "pt-BR": "Ir até alguém", en: "Going to someone" },
        text: {
          "pt-BR": "O personagem não trava mais na quina de um móvel ao ir sozinho até uma pessoa.",
          en: "Your character no longer gets stuck on the corner of a piece of furniture on the way to a person.",
        },
      },
      {
        title: { "pt-BR": "Novidades em abas", en: "What's new in tabs" },
        text: {
          "pt-BR": "O que é novo fica em uma aba, e as melhorias e correções, em outra.",
          en: "New things are in one tab, and improvements and fixes in another.",
        },
      },
      {
        title: { "pt-BR": "Créditos mais simples", en: "Simpler credits" },
        text: {
          "pt-BR": "Só as categorias e os nomes de quem fez. As licenças ficam recolhidas no fim.",
          en: "Just the categories and the names of who made it. The licenses are folded at the end.",
        },
      },
    ],
  },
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
    fixes: [
      {
        title: { "pt-BR": "Portas", en: "Doors" },
        text: {
          "pt-BR": "O lounge e a sala de reunião agora ficam lado a lado, com portas para o corredor. As mesas continuam as mesmas.",
          en: "The lounge and the meeting room are now side by side, with doors onto the corridor. The desks are still the same.",
        },
      },
      {
        title: { "pt-BR": "Tab mostra quem está online", en: "Tab shows who's online" },
        text: {
          "pt-BR": "No escritório, Tab abre e fecha a lista. Nas janelas, as setas para cima e para baixo andam entre os botões.",
          en: "In the office, Tab opens and closes the list. In its windows, the up and down arrows move between buttons.",
        },
      },
      {
        title: { "pt-BR": "Cantos da parede", en: "Wall corners" },
        text: {
          "pt-BR": "Em alguns cantos, dava para entrar na parede. Não dá mais.",
          en: "In some corners, you could walk into the wall. Not anymore.",
        },
      },
      {
        title: { "pt-BR": "Enter que abre o chat", en: "Enter to open the chat" },
        text: {
          "pt-BR": "Em computadores lentos, o Enter podia se perder. Agora ele abre o chat também neles.",
          en: "On slow computers, the Enter key could get lost. Now it opens the chat there too.",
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
    fixes: [],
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
    ],
    fixes: [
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
      {
        title: { "pt-BR": "Mesa fechada barra a entrada", en: "A closed desk keeps people out" },
        text: {
          "pt-BR": "Antes, fechar a mesa só escondia o terminal dos seus agentes. Agora também impede que entrem.",
          en: "Closing your desk used to only hide your agents' terminal. Now it also stops people from coming in.",
        },
      },
      {
        title: { "pt-BR": "Telas no visual novo", en: "Screens in the new look" },
        text: {
          "pt-BR": "A de carregar, a de escritório que não respondeu, a de quem foi expulso ou banido e vários botões.",
          en: "The loading screen, the ones for an office that doesn't respond or being kicked or banned, and several buttons.",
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
    fixes: [],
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
    fixes: [
      {
        title: { "pt-BR": "Terminal mais rápido", en: "Faster terminal" },
        text: {
          "pt-BR": "Em “Meus agentes”, a letra aparece logo depois da tecla, e a tela rola com mais fluidez.",
          en: "In “My agents”, letters show up right after you press the key, and the screen scrolls more smoothly.",
        },
      },
      {
        title: { "pt-BR": "Aceleração por GPU", en: "GPU acceleration" },
        text: {
          "pt-BR": "O terminal usa a placa de vídeo. Se a tela falhar ou piscar, desligue em Esc → “Configurações” → “Gráficos”.",
          en: "The terminal uses your graphics card. If the screen glitches or flickers, turn it off in Esc → “Settings” → “Graphics”.",
        },
      },
      {
        title: { "pt-BR": "Textos revisados", en: "Revised texts" },
        text: {
          "pt-BR": "Nomes mais claros no app todo, em português e em inglês.",
          en: "Clearer names across the app, in English and Portuguese.",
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
    ],
    fixes: [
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
