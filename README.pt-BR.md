[English](README.md) | **Português**

<h1 align="center">
  <img src="docs/media/banner.webp" width="100%" alt="WorkForces: o logo, uma caneca de café com WF, sobre um escritório em pixel art com mesas, pessoas e robôs">
</h1>

<p align="center">Um escritório virtual 2D para times que trabalham com agentes de código.</p>

<p align="center"><a href="https://vitorhrfranco.github.io/WorkForces/pt/">Site e downloads</a> | <a href="docs/guide.pt-BR.md">Guia</a></p>

Cada pessoa entra pelo app de desktop (Windows ou Linux) e chama os seus agentes (Claude Code, Codex ou Gemini), que rodam no computador dela e aparecem como robôs na mesa. Quem chega perto da mesa vê o terminal do agente ao vivo, só olhando.

https://github.com/user-attachments/assets/5d30ed8d-8d6e-43e7-ab30-0c750d3c72e2

## O que dá para fazer

- **Chamar os seus agentes.** Claude Code, Codex ou Gemini, cada um na pasta que você escolher. Você conversa com todos num painel só, com o terminal de verdade.
- **Saber quando precisam de você.** O robô ganha um "!" e o sistema mostra uma notificação. Uma plaquinha em cima do robô mostra o PR e o CI dele.
- **Trabalhar lado a lado.** Chegue perto de uma mesa e veja o agente daquela pessoa ao vivo, ou deixe alguém digitar no seu.
- **Conversar.** Voz que cai com a distância, chat, mensagens privadas e reações rápidas.
- **Reunir.** Uma sala de reunião com porta para bater, reuniões marcadas, quadro branco e compartilhamento de tela.
- **Manter o foco.** Fique Ocupado e ninguém consegue chamar você, ou feche a sua mesa e ninguém entra.
- **Deixar com a sua cara.** O seu personagem, a sua mesa e os seus robôs. No escritório, quatro plantas, três visuais e móveis que mudam de lugar.

**Suas pastas ficam no seu computador:** o escritório só vê o robô e a tela do agente, que sai dali com tokens e senhas mascarados. E não há serviço de fora: o escritório roda no computador de quem hospeda.

## Veja funcionando

<table>
  <tr>
    <td width="34%"><h3>Chame os seus agentes</h3>Claude, Codex ou Gemini: escolha uma pasta e o robô do agente aparece na sua mesa.</td>
    <td><img src="docs/media/call-agent.gif" alt="Três agentes são chamados e os robôs aparecem na mesa"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Converse com eles no app</h3>Todos os agentes num painel só, com o terminal de verdade. Digite e leia a resposta sem sair do escritório.</td>
    <td><img src="docs/media/my-agents.gif" alt="A mesma pergunta vai para o Claude, o Codex e o Gemini em Meus agentes"></td>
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

## Instalar

**Windows:** baixe o `WorkForces-Setup.exe` em [Releases](../../releases) e execute. Se o Windows avisar "O Windows protegeu o computador" (o instalador ainda não tem assinatura), clique em "Mais informações" e em "Executar assim mesmo". Quando ele perguntar do Firewall, libere o app, para outras pessoas entrarem num escritório que você hospedar.

**Linux (x64):** baixe o `WorkForces.AppImage`, torne-o executável (`chmod +x`) e execute. Ele precisa do `libfuse2` (no Ubuntu 24.04: `sudo apt install libfuse2t64`).

O app se atualiza sozinho. Para chamar agentes, é preciso ter a IA que você vai usar instalada e com a sua conta: Claude Code (`claude`), Codex (`codex`) ou, para o Gemini, o Antigravity CLI (`agy`). No Windows 10, instale também o Windows Terminal: `winget install Microsoft.WindowsTerminal`.

## Começar

1. **Entre num escritório.** Clique em "Entrar num escritório" e digite o IP e a porta de quem hospeda, ou em "Criar escritório" para hospedar um no seu computador.
2. **Escolha uma mesa livre.** Ela fica sendo sua naquele escritório.
3. **Chame um agente.** Clique em "Chamar agente", escolha a IA e uma pasta, e o robô aparece na sua mesa.

Ande com as setas ou WASD, segure **V** para falar e aperte **Esc** para abrir o menu. O [guia](docs/guide.pt-BR.md) explica todo o resto.

## Um escritório sempre ligado

Rode o **WorkForces Server** em qualquer máquina Windows ou Linux, em casa ou numa VPS. Baixe em [Releases](../../releases), extraia, rode o `start.cmd` (Windows) ou o `./start.sh` (Linux) e abra a porta 4600 (TCP). O [guia](docs/guide.pt-BR.md#hospedar-com-o-workforces-server) tem as configurações.

## Desenvolvimento

Precisa do Node 22.12 ou mais novo e do pnpm 12 (`npm install -g pnpm@12.11.2`).

```bash
pnpm install
pnpm build
pnpm test
pnpm app      # abre o app a partir do build
```

O [guia](docs/guide.pt-BR.md#desenvolvimento) fala das demonstrações, da arte e de como lançar uma versão.

## Licença

Código disponível, não código livre: [PolyForm Internal Use 1.0.0](LICENSE). Qualquer pessoa ou empresa pode usar o WorkForces no próprio trabalho, inclusive comercialmente, para uso interno; não é permitido redistribuí-lo. A arte do LPC segue a OGA-BY 3.0 ou a CC0, com os créditos em [`assets/CREDITS.md`](assets/CREDITS.md).
