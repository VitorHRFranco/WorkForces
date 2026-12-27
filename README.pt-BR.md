[English](README.md) | **Português**

<h1 align="center">
  <img src="docs/media/banner.webp" width="100%" alt="WorkForces: o logo, uma caneca de café com WF, sobre um escritório em pixel art com mesas, pessoas e robôs">
</h1>

<p align="center">Um escritório virtual 2D para times que trabalham com agentes de código.</p>

<p align="center"><a href="https://vitorhrfranco.github.io/WorkForces/pt/">Site e downloads</a></p>

Cada pessoa entra pelo app de desktop (Windows ou Linux) e chama os seus agentes (Claude Code, Codex ou Gemini), que rodam no computador dela e aparecem como robôs na mesa. Quem chega perto da mesa vê o terminal do agente ao vivo, só olhando.

https://github.com/user-attachments/assets/1b773049-78a9-49f9-8ed3-e597d8cc576a

## Veja funcionando

<table>
  <tr>
    <td width="34%"><h3>Entre no escritório do time</h3>Digite o IP e a porta de quem hospeda e escolha uma mesa livre. Não há serviço de fora no meio.</td>
    <td><img src="docs/media/join.gif" alt="Entrando num escritório por IP e porta e escolhendo a mesa"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Deixe o personagem com a sua cara</h3>Cabelo, roupas, acessórios, a sua mesa e até os seus robôs.</td>
    <td><img src="docs/media/customize.gif" alt="Trocando o cabelo e a roupa do personagem no Personalizar"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Chame os seus agentes</h3>Claude, Codex ou Gemini: escolha uma pasta e o robô do agente aparece na sua mesa.</td>
    <td><img src="docs/media/call-agent.gif" alt="Três agentes são chamados e os robôs aparecem na mesa"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Converse com eles no app</h3>Todos os agentes num painel só, com o terminal de verdade. Digite e leia a resposta sem sair do escritório.</td>
    <td><img src="docs/media/my-agents.gif" alt="A mesma pergunta vai para o Claude, o Codex e o Gemini em Meus agentes"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Mantenha tudo organizado</h3>Clique com o botão direito num robô para renomear ou excluir o agente.</td>
    <td><img src="docs/media/rename.gif" alt="Um robô é renomeado para checkout"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Veja o agente de um colega</h3>Chegue perto de uma mesa e veja o terminal ao vivo. Tokens e senhas são mascarados antes de sair do computador da pessoa.</td>
    <td><img src="docs/media/watch-colleague.gif" alt="O personagem anda até a mesa de uma pessoa do time e vê o agente dela, com o token mascarado"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Converse lado a lado</h3>A mensagem aparece numa bolha em cima de quem escreveu, e reagir leva um clique.</td>
    <td><img src="docs/media/chat.gif" alt="Duas pessoas conversam e uma reage com um joinha"></td>
  </tr>
</table>

## Por que usar

- **Veja o que os agentes do time estão fazendo**, num lugar só, e converse no chat do escritório. A mensagem aparece numa bolha em cima de quem escreveu, e três pontinhos aparecem enquanto a pessoa digita; o chat guarda o histórico, com a data nas mensagens de outros dias. Escrever `@nome` avisa a pessoa, mesmo com o chat fechado ou o app em segundo plano. Clicar no nome de alguém no chat, ou em "Mensagem" no painel de quem está online, abre uma conversa privada numa aba do chat, com contador de não lidas e aviso de mensagem nova; funciona só entre quem está no escritório, sem bolha em cima do personagem, e o servidor guarda só as últimas 50 mensagens de cada conversa, na memória. Dentro da sala de reunião, o chat troca para uma aba da sala: só quem está nela lê e vê a bolha, o painel de quem está online mostra quem está na reunião, e a conversa da sala some quando todos saem. (Num mapa personalizado, a sala é um retângulo do tipo `room` no Tiled.)
- **Suas pastas ficam no seu computador.** O escritório só vê o robô e a tela do agente, que sai do seu computador com tokens e senhas mascarados.
- **Hospede você mesmo**, no seu computador pelo app ou num servidor. Sem serviço de fora.

## Instalar

1. Baixe o `WorkForces-Setup.exe` em [Releases](../../releases) e execute. Ele instala por usuário, sem pedir administrador, e o app se atualiza sozinho. Depois de atualizar, ele mostra o que mudou, uma vez só; "Novidades", na tela inicial, mostra de novo.
2. Se o Windows avisar "O Windows protegeu o computador" (o instalador ainda não tem assinatura), clique em "Mais informações" e em "Executar assim mesmo".
3. O app abre no idioma do Windows (português ou inglês); dá para trocar em "Idioma", na tela inicial. Na primeira abertura, o Windows pede para liberar o app no Firewall: libere, para outras pessoas entrarem num escritório que você hospedar. Se não estiver liberado, o app pede de novo (com o pedido de administrador do Windows) cada vez que você ligar o seu escritório; dá para negar e hospedar assim mesmo, mas talvez os outros não consigam entrar.
   - **Para todos os usuários** (o assistente oferece): pede administrador, instala em `C:\Program Files\WorkForces`, e cada atualização automática também pede administrador (é do Windows). Se o administrador for outra conta, o "Sim" do desinstalador para apagar os dados apaga os dessa conta, não os de quem usa o app (a pergunta mostra o caminho).
   - Ao desinstalar logo depois de fechar o app, pode aparecer "Há agentes do WorkForces abertos…" enquanto o escritório deste computador termina de fechar: "Repetir" resolve.
4. Para chamar agentes, o computador precisa da IA que você vai usar, já com a sua conta: Claude Code (o comando `claude`), Codex (`codex`) ou, para o Gemini, o Antigravity CLI (`agy`), que tomou o lugar do Gemini CLI. Precisa também do Windows Terminal, que já vem no Windows 11 (no Windows 10: `winget install Microsoft.WindowsTerminal`). O Node.js vem com o app.

**Linux (x64):** baixe o `WorkForces.AppImage`, torne-o executável (`chmod +x`) e execute; ele se atualiza sozinho. Tudo funciona no Linux, inclusive chamar agentes: o agente abre num terminal que você já tem (GNOME Terminal, Konsole, Ptyxis, kitty, Alacritty, xterm e outros são achados sozinhos; o `WF_TERMINAL` escolhe outro), e é preciso ter a IA que você vai usar (veja o item 4); se o app não a achar (npm pelo nvm, por exemplo), ponha um link dela em `~/.local/bin`. O AppImage pede o `libfuse2` nas distribuições que não o trazem (no Ubuntu 24.04: `sudo apt install libfuse2t64`).

## Começar

- **Seu nome:** você escolhe no "Personalizar", junto com o personagem, e ele é o mesmo em todo escritório. Trocou ali, ele muda em cada escritório na próxima vez que você entrar.
- **Seu personagem:** o "Personalizar" escolhe o corpo, a cor dos olhos, o cabelo (curto, médio, longo ou preso), a roupa, o chapéu e os óculos. A aba "Outfits" tem conjuntos prontos para o trabalho, para o dia a dia e para Natal, Halloween e festa junina, e um clique traz de volta o que você estava usando.
- **Sua mesa:** a aba "Mesa" do "Personalizar" escolhe a cor da mesa, a do notebook e um enfeite (bromélia ou flores). Como o personagem, o estilo é seu: a mesa que você ocupar, em qualquer escritório, aparece com ele.
- **Seus robôs:** a aba "Robô" do "Personalizar" escolhe uma cor (8 opções) e um acessório (chapéu, antena, óculos, laço, headset, coroa ou gorro) para os robôs dos seus agentes. É um estilo só para todos eles, e todo mundo no escritório vê. O "Aleatório" só experimenta combinações: nada é enviado até você confirmar.
- **Entrar num escritório:** na tela inicial, "Entrar num escritório": digite o IP e a porta de quem hospeda e, depois, uma senha (e a senha do escritório, se ele tiver). Na primeira vez, a conta nasce ali com o seu nome e essa senha; o app lembra dela.
- **Primeira vez num escritório:** o app mostra o escritório inteiro e pede que você escolha a mesa: passe o mouse numa livre para ver a área dela contornada de branco, e clique nela. Só então você entra de fato e os outros te veem. O escritório comporta uma pessoa por mesa (de 4 a 12, conforme a planta): sem mesa livre, ele avisa que está cheio. A mesa fica com a conta mesmo com a pessoa offline; um admin libera expulsando ou banindo a pessoa.
- **Lotação à vista:** a lista de escritórios e a tela de entrar mostram a lotação de cada escritório ("6/8 mesas"; com conta ali, também quantas pessoas estão online: "2 online · 6/8 mesas"), e a lista marca os cheios com o selo "Cheio". Se o escritório está cheio e o app não conhece sua conta ali, ele avisa logo depois de "Continuar", antes de pedir a senha; se você já tem mesa lá, "Já tenho mesa aqui" deixa entrar mesmo assim.
- **Criar o seu:** na tela inicial, "Criar escritório". Dê um nome, escolha a cara dele e marque "Hospedar LAN" (redes locais) ou "Hospedar WAN" (internet); o app escolhe a porta e roda o escritório no seu computador. No "Hospedar WAN", ele também pede ao roteador para abrir a porta, por UPnP, PCP ou NAT-PMP; se o roteador não abrir, redirecione a porta à mão. O escritório fica no ar enquanto o app estiver aberto, mesmo com a janela fechada (na bandeja). Para chamar os colegas, mande o seu IP e a porta (aparecem em "Meu escritório") e a senha do escritório, se você definiu uma em "Configurar".
- **Planta, visual e piso:** ao criar o escritório, escolha a planta (Clássica, com 8 mesas, Compacta, com 4, Aberta, com 12, ou Salas, com 10), o visual (Corporativo, Estúdio ou Acolhedor) e o piso (carpete cinza ou azul, cimento queimado, porcelanato ou madeira), com a prévia ao lado. Dá para trocar depois em "Meu escritório" → "Configurar": salvar reinicia o escritório, e quem está conectado passa a ver o novo sem fazer nada. Contas, personagens, quadro branco e reuniões marcadas continuam. Quem tinha uma mesa que deixa de existir passa para uma livre; se há mais pessoas com mesa do que mesas na planta nova, o escritório fica como estava e diz o porquê.

## No escritório

- Ande com as setas ou WASD. Chegue perto de uma mesa para ver o terminal dos agentes daquela pessoa.
- **"Chamar agente" → Claude, Codex ou Gemini** abre o seletor de pastas; o agente abre numa janela de terminal, na pasta escolhida (o Windows Terminal, no Windows), e o robô aparece na sua mesa com o nome da pasta (ex.: `Meu Projeto` → `meu-projeto`). É esse nome que o escritório vê, com o logo da IA ao lado do robô. A IA que não está instalada aparece apagada ("Não encontrado"); depois de instalar, clique nela, e o app a procura de novo, sem precisar reabrir. O botão direito num agente seu abre as opções de renomear e fechar. A janela abre minimizada: você continua no app e acompanha o agente em "Meus agentes"; no Linux isso vale para o xterm, o kitty e o xfce4-terminal, e o GNOME Terminal, o Konsole, o Ptyxis e os outros, que não têm essa opção, abrem na frente.
- **"Meus agentes"** mostra os seus agentes e deixa digitar neles; quem visita a sua mesa só olha, a não ser que você deixe alguém digitar (abaixo). A aba **Histórico** mostra o que cada agente local fez hoje e nos 6 dias anteriores (linha do tempo e total trabalhando), guardado só no seu computador.
- **Permitir uso de IA:** em "Meus agentes", "Permitir uso de IA" mostra quem está na sua mesa agora; clique numa pessoa e ela passa a digitar no terminal daquele agente, para parear numa tarefa. Clique de novo para remover a permissão. Todos que assistem veem "bia pode digitar neste agente". É uma pessoa por vez, e só enquanto ela está na sua mesa: sair da mesa ou do escritório, você fechar a mesa ou remover a permissão acaba com ela, e voltar não a devolve. **A pessoa digita no seu computador, com as permissões do seu agente**: permita só quem você deixaria usar o seu teclado. Duas travas protegem: o servidor só repassa o que essa pessoa digita enquanto ela assiste da sua mesa, e a ponte no seu computador confere de novo, antes de escrever, se é quem tem a sua permissão; um servidor com bug ou mal-intencionado não consegue digitar no seu agente. Até 4096 bytes por mensagem e 16 KB/s; o log da ponte diz quem pode digitar, nunca o que foi digitado.
- **Voz:** converse com quem está perto de você no mapa; o som cai com a distância, e as paredes da sala de reunião e a mesa de cada pessoa seguram a conversa lá dentro. Segure **V** para falar (com o WorkForces em foco). Na barrinha de baixo, o headset muta todos, e junto o seu microfone; o botão do microfone muta só ele. Em Esc → Configurações → Sons dá para usar o microfone aberto (ele começa mutado a cada entrada), trocar a tecla, escolher e testar o microfone e a saída de som, ligar ou desligar a redução de ruído e ajustar o volume. Em "N online" você vê quem está falando ou mutado, e pode mutar uma pessoa só para você até fechar o app. A voz passa pelo servidor do próprio escritório, que só a entrega a quem pode ouvir e nunca a grava. Ela usa a mesma porta do resto do escritório; um WorkForces Server anterior a este recurso precisa ser atualizado para ter voz.
- **Compartilhar a tela:** na sala de reunião ou dentro da sua mesa, clique no monitor da barrinha e escolha a janela de um aplicativo ou a tela inteira. Só quem está ali com você vê, uma tela por vez em cada lugar, e quem entra depois vê também. O resto do escritório vê apenas um selo vermelho "Ao vivo" ao lado do seu nome. Enquanto a tela está no ar, uma faixa por cima de tudo diz quantas pessoas estão vendo e tem o botão **Parar**; o monitor da barrinha fica verde, e um clique nele troca a janela ou o som sem parar; sair da sala ou da mesa, ou ficar Ocupado, também para. Para quem está ali, aparece no canto a primeira imagem da tela, pequena e desfocada: um clique começa a assistir, e dois cliques na imagem abrem ou fecham a tela cheia. Com o mouse em cima, os botões de parar de assistir e de tela cheia ficam dentro do quadro. Quem compartilha vê ali a própria transmissão, que para enquanto o app está sem foco; se ela virar um espelho infinito, porque o app está no monitor mostrado, o app avisa antes. O app não esconde senhas que apareçam na tela, então prefira mostrar uma janela. No Windows dá para mandar também o som do computador: marque a caixinha antes de compartilhar. Vai tudo o que estiver tocando, de qualquer programa, menos o próprio WorkForces. A imagem passa pelo escritório sem ser gravada: até 1920×1080 a 15 quadros por segundo, com no máximo 2 Mbps para cada pessoa que assiste. O alvo de envio de quem hospeda é de 12 Mbps, somando todas as telas; com muita gente, a qualidade cai. No Linux com X11 funciona como no Windows; com Wayland é experimental: quem pergunta o que mostrar é o sistema, e a faixa pode não ficar por cima das outras janelas. Um WorkForces Server anterior a este recurso precisa ser atualizado para ter isso.
- **Portas:** a sala de reunião, o lounge da planta Clássica e as salas da planta Salas têm portas, que abrem para o lado de quem passa e encostam depois. Num mapa próprio elas são opcionais, e um WorkForces Server anterior a este recurso precisa ser atualizado para mostrá-las.
- **Decorar:** o dono e os admins abrem "Escritório" → "Decorar" e mudam os móveis com o escritório aberto: 53 peças (plantas, assentos, mesas e jogos, móveis de escritório, copa, parede e tapetes), muitas com outras cores e viradas para outros lados. Arraste uma peça para mudá-la de lugar, clique nela para virar, trocar a cor ou tirar, e use Ctrl+Z para desfazer. Uma peça que não cabe ou que fecharia uma porta ou um caminho fica vermelha e diz o porquê. Todos veem a decoração nova quando você salva, sem recarregar nada, e dá para sentar nos sofás, cadeiras e pufes que você colocar. As mesas de trabalho, as paredes e os móveis da sala de reunião ficam com a planta. Só uma pessoa decora por vez, cada planta com cada visual guarda a própria decoração, e "Voltar ao original" põe de volta os móveis da planta.
- **Reuniões:** dentro da sala de reunião, clique em **Iniciar reunião**, clique em **Convidar** e feche a sala. Com ela fechada, a porta fica vermelha e só entra quem foi convidado; quem está fora não ouve nem lê o chat da sala. Quem já estava dentro pode ficar, mas sem convite não volta se sair. Quem não tem convite pode **bater na porta**, parando na frente dela ou clicando nela: quem conduz a reunião deixa entrar ou não, e todos na sala ouvem a batida. Se quem iniciou ficar 30 segundos fora, a reunião passa para quem está na sala há mais tempo, e a sala vazia abre sozinha. O dono e os admins não entram sem convite, mas podem encerrar a reunião. Também dá para marcar reuniões com antecedência em **"Escritório" → "Reuniões"**: escolha o assunto, o dia, a hora (no fuso do seu computador), a duração e os convidados (mesmo fora do escritório agora). Só quem marcou e os convidados veem o assunto e os nomes; os outros veem apenas "Sala ocupada". Cinco minutos antes e na hora, cada participante recebe um aviso com **Ir para a sala** (e notificação do sistema com o app fora de foco; em Ocupado fica em silêncio e aparece na volta se a reunião não acabou). Ao entrar na sala na hora, quem marcou inicia a reunião com os convites prontos; quem foi convidado pode clicar em **Não vou**, e quem marcou, o dono e os admins podem cancelar. A sala também tem um **quadro branco** (pelo quadro na parede ou pelo botão **Quadro** no alto): quem está dentro desenha à mão livre com caneta e borracha em quatro tamanhos, cria e move post-its ao vivo, vê o cursor dos outros com o nome de cada um, desfaz as próprias ações e pode salvar como imagem PNG. O quadro da sala fica guardado no servidor; numa reunião fechada ele abre em branco só para aquela reunião e some quando a porta abre ou a reunião acaba, devolvendo o quadro de antes. Um WorkForces Server anterior a este recurso precisa ser atualizado para ter reuniões, a batida na porta, o agendamento e o quadro branco.
- **Cota da IA:** passe o mouse no seu robô, ou abra o agente em "Meus agentes", para ver quanto resta da cota em cada janela e quando ela renova. Só você vê: ela é lida dos programas da IA no seu computador, sem gastar cota, e não vai ao escritório. No Claude, aparece depois da primeira resposta; com chave de API, não há cota para mostrar.
- **PR do agente:** quando o ramo em que o seu agente trabalha tem um PR aberto no GitHub, uma plaquinha em cima do robô mostra o número e o CI (três pontos: rodando; ✓: passou; ✕: falhou). Clique nela para abrir o PR no navegador. Quando o CI inteiro termina, uma notificação avisa, e ao entrar no app você vê se ele passou ou falhou. Com o botão direito no robô, **Juntar PR** junta depois de confirmar. Só você vê, a não ser que ligue "Mostrar meus PRs aos colegas" em Esc → Configurações → Geral: aí o escritório vê o número, o link (que tem o nome do repositório) e o CI, e um colega pode aprovar o PR com o botão direito no seu robô. Precisa do [GitHub CLI](https://cli.github.com) (`gh`) instalado e com a sua conta (`gh auth login`): o app usa o login dele e não guarda senha nem token. Sem ele, ou sem o login, nada aparece, e a opção de mostrar aos colegas fica travada. O colega não precisa dele para ver e abrir o seu PR, só para aprovar. Para mostrar aos colegas, um WorkForces Server anterior a este recurso precisa ser atualizado.
- **Avisos dos agentes:** quando um agente seu termina a vez ou para esperando você (uma permissão, uma pergunta), o robô dele ganha um "!" amarelo só na sua tela, e o sistema mostra uma notificação ("loja terminou", "loja está esperando você"), mesmo com o app minimizado ou na bandeja. Clicar nela abre o agente em "Meus agentes". No Claude, o app acrescenta hooks só para aquela sessão, junto dos seus, e os tira quando ela acaba; o Codex e o Gemini dizem o estado no próprio terminal, e nada é mudado na configuração deles. Dá para desligar em Esc → Configurações → Geral → "Avisos dos agentes".
- **Sons:** sons curtos tocam quando outra pessoa entra no escritório, nos avisos (@menções, mensagens privadas e avisos de agentes) e ao abrir ou fechar menus e o chat; dá para desligar ou mudar o volume em Esc → Configurações.
- **Menu de pausa:** aperte Esc no escritório (sem nada mais aberto) para abrir o menu de pausa: "Continuar", "Configurações" e "Sair do escritório". As setas para cima e para baixo andam entre as opções, e Enter escolhe. Ele também abre em "Escritório" → "Menu (Esc)". Se mais de um computador tem acesso à sua conta, as Configurações mostram também "Computadores", onde dá para revogar o de um perdido.
- **Animações:** os botões inclinam quando estão em uso, os itens dos menus saem em cascata e painéis, janelas e abas entram deslizando. A escolha é do app, independente do "reduzir movimento" do sistema; dá para desligar em Esc → Configurações → Gráficos → "Animações".
- **Sua mesa é uma bolha de privacidade:** quem chega perto vê a área dela demarcada no chão, verde se aberta e vermelha se fechada. Aberta, a conversa ali dentro some logo depois da borda. **"Escritório" → "Mesa: aberta"** alterna para "fechada": ninguém entra, ninguém de fora ouve o que se fala ali, e o terminal dos seus agentes fica escondido. Quem já está dentro fica, para conversar em particular; quem sai só volta quando você abrir. Um WorkForces Server anterior a este recurso precisa ser atualizado: com ele, fechar só esconde o terminal.
- **"Escritório" → status** alterna entre Disponível e Ocupado; todos veem como uma bolinha ao lado do seu nome. **Ausente** é automático: minimizar o app, fechá-lo na bandeja ou ficar 5 minutos sem mexer nele deixa você Ausente, com o personagem esmaecido, até voltar. Ausente, você continua ouvindo quem chamar.
- **Ocupado** é para reuniões: seu personagem para, ninguém ouve você nem consegue chamar, e as notificações ficam em silêncio. A tela desfoca e mostra só o botão "Voltar para Disponível". Na volta, a voz fica como estava e um aviso resume as menções e mensagens que chegaram. Seus agentes continuam trabalhando.
- **"Escritório" → recado** guarda um recado curto (até 60 caracteres, como "almoçando, volto 14h"). Ele aparece num post-it na sua mesa enquanto você está Ausente ou Ocupado e some quando você volta. Fica guardado para a próxima vez, até você apagar ou sair do escritório.
- **Zoom:** a roda do mouse, ou a pinça no touchpad, aproxima e afasta o mapa de 1× a 4×, sem pulos, e para onde você deixar; **+** e **−** pulam entre os tamanhos inteiros. Arraste o mapa para olhar em volta sem sair do lugar. **0** volta ao tamanho normal e ao seu personagem, e andar também traz a câmera de volta. O app lembra o tamanho.
- **Teclas 1 a 5** no mapa (ou os cinco botões acima do campo do chat) mostram uma reação rápida em cima do seu personagem por alguns segundos: 👍 ❤️ 😂 🎉 ☕.
- **"N online"**, no alto, ou a tecla Tab, abre e fecha quem está aqui: a miniatura de cada pessoa, quantos agentes ela tem e o status. Clique num nome e seu personagem anda sozinho até a mesa da pessoa, contornando paredes e móveis (ou até ela, se não tiver mesa); qualquer seta interrompe a caminhada.
- **Cutucar:** passe o mouse numa pessoa no mapa e clique, ou use o botão da mão em "N online", para chamar alguém que está fora do app, mesmo com o som mutado: o ícone pisca na barra de tarefas e aparece uma notificação. Dá para cutucar cada pessoa uma vez a cada 30 segundos, e nunca quem está Ocupado.
- **Admins** veem botões ao lado de cada pessoa em "N online": **Expulsar** (a pessoa sai na hora e perde a mesa, e pode voltar com a senha), **Banir** (o mesmo, e a conta não entra mais), **Promover a admin** e **Tirar admin**. Expulsar e banir pedem confirmação, e "Banidos (N)", no rodapé, lista as contas banidas com **Desbanir**. O **dono** do escritório (os admins da configuração do servidor; no escritório que você hospeda, a sua conta) tem o selo "dono" e não pode ser expulso, banido nem rebaixado pelos outros admins; ninguém usa esses botões em si mesmo. Todos veem "dono" e "admin" ao lado desses nomes.
- **Escolher a mesa:** clique numa mesa livre e confirme para ficar com ela; a sua antiga fica livre e seus agentes vão junto. Mesa de outra pessoa não dá para pegar.
- Fechar o app não fecha os agentes.

## Hospedar com o WorkForces Server

Para um escritório sempre ligado, sem depender do computador de ninguém, rode o **WorkForces Server** em qualquer máquina Windows ou Linux (um servidor em casa, uma VPS):

1. Baixe o `WorkForces-Server-windows-x64.zip`, o `WorkForces-Server-linux-x64.tar.gz` ou o `WorkForces-Server-linux-arm64.tar.gz` em [Releases](../../releases) e extraia. Os x64 são para máquinas x86 de 64 bits; o arm64 é para Linux ARM de 64 bits, como uma VM ARM na nuvem ou um Raspberry Pi com sistema de 64 bits. No Linux, é preciso uma distribuição com glibc (Ubuntu, Debian, Fedora…; não Alpine).
2. Rode o `start.cmd` (Windows) ou o `./start.sh` (Linux). O Node.js vem junto. A primeira execução cria o `server.json`.
3. Abra a porta (padrão 4600, TCP) no firewall e, para gente de fora da sua rede, redirecione-a no roteador.
4. Edite o `server.json` para definir o nome do escritório, a porta, a senha do escritório, os admins, a planta (`plan`), o visual (`look`) e o piso (`floor`), e reinicie. Na janela do servidor dá para digitar `op`, `deop`, `kick`, `ban`, `unban`, `password` e `stop` (`help` lista todos); `op` cria um dono, e `kick` também revoga os acessos dos computadores da pessoa e libera a mesa. O `README.txt` que vem junto explica cada campo.

As pessoas entram pelo app em "Entrar num escritório", com o IP e a porta do servidor. O servidor usa um certificado próprio; o app confia nele na primeira conexão.

## Desenvolvimento

Precisa do Node 22.12 ou mais novo e do pnpm 12 (`npm install -g pnpm@12.11.2`).

```bash
pnpm install
pnpm build
pnpm test
pnpm app      # abre o app a partir do build
```

- `pnpm e2e` (Electron e Playwright) roda no CI; `pnpm demo` grava a sessão de demonstração e `pnpm demo:gifs` monta com ela os GIFs deste README (precisa de Python com Pillow, NumPy e imageio-ffmpeg; melhor num computador com placa de vídeo).
- A arte vem do [LPC Revised](https://github.com/ElizaWy/LPC) e do [LPC Universal](https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator) e é gerada por `tools/art/build_art.py`.
- **Lançar uma versão:** mude a `version` em `packages/app/package.json`, escreva as novidades em `packages/protocol/src/news.ts` (sem elas, um teste falha), faça o commit, `git tag vX.Y.Z` (igual à `version`, senão o release falha) e `git push origin vX.Y.Z`. O workflow "Instalador" cria o release em rascunho; publique-o no GitHub, e só então o app instalado se atualiza.

## Licença

Código disponível, não código livre: [PolyForm Internal Use 1.0.0](LICENSE). Qualquer pessoa ou empresa pode usar o WorkForces no próprio trabalho, inclusive comercialmente, para uso interno; não é permitido redistribuí-lo. A arte do LPC segue a OGA-BY 3.0 ou a CC0, com os créditos em [`assets/CREDITS.md`](assets/CREDITS.md).
