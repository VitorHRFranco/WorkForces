[English](README.md) | **Português**

<p align="center">
  <img src="packages/client/public/brand/logo.svg" width="96" alt="Logo do WorkForces: uma caneca de café com WF">
</p>

<h1 align="center">WorkForces</h1>

<p align="center">Um escritório virtual 2D para times que trabalham com agentes de código.</p>

Cada pessoa entra pelo app de desktop (Windows) e chama os seus agentes (Claude Code), que rodam no computador dela e aparecem como robôs na mesa. Quem chega perto da mesa vê o terminal do agente ao vivo, só olhando.

![O avatar anda até a mesa de outra pessoa, vê o terminal do agente dela ao vivo, com o token mascarado, e as duas conversam no chat](docs/media/demo.gif)

## Por que usar

- **Veja o que os agentes do time estão fazendo**, num lugar só, e converse no chat do escritório.
- **Suas pastas ficam no seu computador.** O escritório só vê o robô e a tela do agente, que sai do seu computador com tokens e senhas mascarados.
- **Hospede você mesmo**, no seu computador pelo app ou num servidor. Sem serviço de fora.

## Instalar

1. Baixe o `WorkForces-Setup-<versão>.exe` em [Releases](../../releases) e execute. Ele instala por usuário, sem pedir administrador, e o app se atualiza sozinho.
2. Se o Windows avisar "O Windows protegeu o computador" (o instalador ainda não tem assinatura), clique em "Mais informações" e em "Executar assim mesmo".
3. O app abre no idioma do Windows (português ou inglês); dá para trocar em "Idioma", na tela inicial. Na primeira abertura, o Windows pede para liberar o app no Firewall: libere, para outras pessoas entrarem num escritório que você hospedar.
4. Para chamar agentes, o computador precisa do Claude Code (o comando `claude`) e do Windows Terminal, que já vem no Windows 11 (no Windows 10: `winget install Microsoft.WindowsTerminal`). O Node.js vem com o app.

## Começar

- **Entrar num escritório:** na tela inicial, "Entrar num escritório": digite o IP e a porta de quem hospeda e, depois, seu nome e uma senha (e a senha do escritório, se ele tiver). Com um nome novo, a conta nasce ali; o app lembra dela.
- **Criar o seu:** na tela inicial, "Criar escritório". Dê um nome e escolha "Hospedar LAN" (redes locais) ou "Hospedar WAN" (internet); o app escolhe a porta e roda o escritório no seu computador. O escritório fica no ar enquanto o app estiver aberto, mesmo com a janela fechada (na bandeja). Para chamar os colegas, mande o seu IP e a porta (aparecem em "Meu escritório") e a senha do escritório, se você definiu uma em "Configurar".

## No escritório

- Ande com as setas ou WASD. Chegue perto de uma mesa para ver o terminal dos agentes daquela pessoa.
- **"Chamar agente" → Claude** abre o seletor de pastas do Windows; o agente abre numa janela do Windows Terminal, na pasta escolhida, e o robô aparece na sua mesa com o nome da pasta (ex.: `Meu Projeto` → `meu-projeto`). É esse nome que o escritório vê.
- **"Meus agentes"** mostra os seus agentes e deixa digitar neles; quem visita a sua mesa só olha.
- **"Escritório" → "Mesa: aberta"** alterna para "fechada" e esconde o terminal dos seus agentes de quem passa.
- Fechar o app não fecha os agentes. Outras IAs (Codex, Gemini) aparecem como "em breve".

## Servidor para um time

Para um escritório sempre ligado, sem depender do computador de ninguém, há um exemplo com Docker e Caddy em [`deploy/`](deploy/). Com o repositório clonado no servidor, um nome no DNS apontando para ele e as portas 80 e 443 abertas, rode na pasta `deploy/`:

```bash
WF_DOMAIN=escritorio.exemplo.com docker compose up -d --build
docker compose logs workforces   # o log do servidor (os admins vêm do WF_ADMINS)
```

## Desenvolvimento

Precisa do Node 22.12 ou mais novo e do pnpm 12 (`npm install -g pnpm@12.11.2`).

```bash
pnpm install
pnpm build
pnpm test
pnpm app      # abre o app a partir do build
```

- `pnpm e2e` (Electron e Playwright) roda no CI; `pnpm demo` grava o GIF deste README (precisa de Python com Pillow; melhor num computador com placa de vídeo).
- A arte vem do [LPC Revised](https://github.com/ElizaWy/LPC) e é gerada por `tools/art/build_art.py`.
- **Lançar uma versão:** mude a `version` em `packages/app/package.json`, faça o commit, `git tag vX.Y.Z` (igual à `version`, senão o release falha) e `git push origin vX.Y.Z`. O workflow "Instalador" cria o release em rascunho; publique-o no GitHub, e só então o app instalado se atualiza.

## Licença

Código disponível, não código livre: [PolyForm Internal Use 1.0.0](LICENSE). Qualquer pessoa ou empresa pode usar o WorkForces no próprio trabalho, inclusive comercialmente, para uso interno; não é permitido redistribuí-lo. A arte do LPC segue a OGA-BY 3.0, com os créditos em [`assets/CREDITS.md`](assets/CREDITS.md).
