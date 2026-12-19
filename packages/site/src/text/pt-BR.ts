import type { SiteText } from "./type.ts";

export const ptBR: SiteText = {
  lang: "pt-BR",
  title: "WorkForces: o escritório do seu time e dos agentes dele",
  description: "Um escritório 2D onde o seu time trabalha ao lado dos agentes de código. Chame o Claude, o Codex ou o Gemini na sua mesa e veja ao vivo os agentes dos colegas. Para Windows e Linux.",
  nav: { label: "Nesta página", demos: "Demonstrações", how: "Como funciona", host: "Hospedar", install: "Instalar", questions: "Perguntas" },
  other: { label: "English", lang: "en" },
  hero: {
    title: "O escritório do seu time e dos agentes dele",
    lead: "Chame o Claude, o Codex ou o Gemini na sua mesa e veja ao vivo o que os agentes dos colegas estão fazendo.",
    imageAlt: "O escritório do WorkForces em pixel art: duas pessoas nas suas mesas, uma delas com três robôs de agentes",
  },
  download: {
    windows: "Baixar para Windows",
    linux: "Baixar para Linux",
    other: "Ver os downloads",
    otherNote: "para Windows e Linux",
    alsoWindows: "Versão para Windows",
    alsoLinux: "Versão para Linux",
    all: "Todos os downloads",
    version: (version, size) => `versão ${version}, ${size}`,
  },
  demos: {
    title: "Um dia no escritório",
    scenes: {
      join: { tab: "Entrar no escritório", text: "Digite o IP e a porta de quem hospeda e escolha uma mesa livre." },
      customize: { tab: "Personalizar", text: "Cabelo, roupas, acessórios, a sua mesa e até os seus robôs." },
      "call-agent": { tab: "Chamar agentes", text: "Escolha Claude, Codex ou Gemini e uma pasta. O robô do agente aparece na sua mesa." },
      "my-agents": { tab: "Conversar com eles", text: "Todos os seus agentes num painel só, com o terminal de verdade. Digite e leia a resposta sem sair do escritório." },
      rename: { tab: "Renomear ou excluir", text: "Clique com o botão direito num robô seu para trocar o nome ou mandá-lo embora." },
      "watch-colleague": { tab: "Ver o agente de um colega", text: "Chegue perto de uma mesa e veja o terminal ao vivo. Tokens e senhas são mascarados antes de sair do computador da pessoa." },
      chat: { tab: "Chat", text: "A mensagem aparece numa bolha em cima do seu personagem, e reagir leva um clique." },
    },
  },
  tour: { title: "O passeio completo em dois minutos", text: "De entrar no escritório até o fim do dia, com som. Os títulos do vídeo estão em inglês." },
  how: {
    title: "Como funciona",
    items: [
      { title: "Os agentes rodam no seu computador", text: '"Chamar agente" abre o Claude Code, o Codex ou o Antigravity (para o Gemini) num terminal, na pasta que você escolher. Seus arquivos ficam onde estão: o escritório só vê o robô e a tela do agente.' },
      { title: "Você sabe quando precisam de você", text: 'Quando um agente termina ou para e pergunta algo, o robô dele ganha um "!" e o sistema mostra uma notificação. Clique nela para abrir o agente em "Meus agentes".' },
      { title: "Converse com quem está perto", text: "Chegue perto de alguém e segure V para falar. O som cai com a distância, e o que se fala na sala de reunião fica nela. A voz passa pelo próprio escritório e nunca é gravada." },
      { title: "Os segredos são mascarados na origem", text: "Tokens e senhas são cobertos no seu computador antes de a tela ir para o escritório. Você também pode fechar a sua mesa, e ninguém vê os seus terminais." },
      { title: "O escritório é de quem hospeda", text: "Ele roda no computador dessa pessoa, e todos se conectam direto nele. Não há serviço de fora nem cadastro num site." },
    ],
  },
  host: {
    title: "Hospede você mesmo",
    ways: [
      {
        title: "Pelo app",
        text: [
          'Clique em "Criar escritório" e escolha "Hospedar LAN", para a rede local, ou "Hospedar WAN", para pessoas pela internet.',
          "Mande o seu IP e a porta para o time. O escritório fica no ar enquanto o app estiver aberto, mesmo na bandeja.",
        ],
      },
      {
        title: "Com o WorkForces Server",
        text: [
          "Para um escritório sempre ligado, rode o servidor em qualquer máquina Windows ou Linux, em casa ou numa VPS.",
          "Extraia, rode o `start.cmd` ou o `./start.sh` e abra a porta 4600 no firewall. O Node.js vem junto.",
        ],
      },
    ],
  },
  install: {
    title: "Instalar",
    files: {
      windows: "WorkForces para Windows",
      linux: "WorkForces para Linux",
      "server-windows": "WorkForces Server para Windows",
      "server-linux": "WorkForces Server para Linux",
      "server-linux-arm64": "WorkForces Server para Linux ARM64",
    },
    windows: [
      "Execute o instalador. Ele não pede administrador, e o app se atualiza sozinho.",
      'Se aparecer "O Windows protegeu o computador", clique em "Mais informações" e em "Executar assim mesmo". O instalador não tem assinatura.',
      "Os agentes abrem no Windows Terminal, que já vem no Windows 11. No Windows 10: `winget install Microsoft.WindowsTerminal`.",
    ],
    linux: [
      "Torne o AppImage executável com `chmod +x` e execute. Ele se atualiza sozinho.",
      "Se a sua distribuição não traz o `libfuse2`, instale. No Ubuntu 24.04: `sudo apt install libfuse2t64`.",
      "Os agentes abrem no terminal que você já tem.",
    ],
    ai: {
      title: "Para chamar agentes",
      text: [
        "Instale a IA que você usa e entre com a sua conta: Claude Code (`claude`), Codex (`codex`) ou Antigravity (`agy`, para o Gemini).",
        "Para entrar no escritório e ver os colegas, não precisa de nenhuma.",
      ],
    },
  },
  questions: {
    title: "Perguntas",
    items: [
      { q: "É grátis?", a: "Sim, inclusive para uso interno em empresas. A licença não permite redistribuir o app." },
      { q: "O WorkForces cobra pela IA?", a: "Não. Os agentes usam as contas que você já tem no Claude, no Codex ou no Gemini." },
      { q: "Um colega pode digitar no meu agente?", a: "Só se você deixar, uma pessoa por vez, enquanto ela está na sua mesa. Ela digita com as permissões do seu agente: libere só quem você deixaria usar o seu teclado." },
      { q: "Quantas pessoas cabem num escritório?", a: "Uma por mesa. O mapa padrão tem oito." },
      { q: "Tem para Mac ou celular?", a: "Não. O app é para Windows e Linux, em computadores x86 de 64 bits." },
    ],
  },
  footer: { source: "WorkForces no GitHub", license: "Licença", art: "Créditos da arte (LPC Revised, OGA-BY 3.0)", fonts: "Fontes: Fredoka, Patrick Hand e JetBrains Mono (OFL)" },
};
