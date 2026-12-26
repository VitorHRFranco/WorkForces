WorkForces Server
=================

(Português abaixo.)

Run the office on any machine: start it, open the port, and people join from the WorkForces app with the IP and port.

Start
-----
- Windows: double-click start.cmd (or run it in a terminal).
- Linux: ./start.sh
The first run creates server.json with the defaults. Edit it and restart to change the settings.
Open the port (default 4600, TCP) on the firewall and, to accept people from the internet, forward it on the router.

Voice uses the same port and sends about 50 kbit/s to each person who hears someone talking (eight people talking at
once in the same room: about 3 Mbit/s of upload). The server never records it. People need an app version with voice to talk.

server.json
-----------
  "name"            the office name shown in the app (1 to 40 characters), or null
  "port"            the port (default 4600)
  "officePassword"  asked only to create an account; null means anyone who reaches the server can create one
  "admins"          the account names that own the office (OP): no admin can kick, ban or demote them
                    (a name with no account yet goes to whoever creates it first; the server log warns)
  "dataDir"         where the accounts and the certificate are kept (relative to this folder)
  "plan"            the floor plan: classic (8 desks), compact (4), open (12) or rooms (10)
  "look"            walls and furniture: corporate, studio or cozy
  "floor"           the floor around the desks: carpet-gray, carpet-blue, concrete, porcelain or wood; null uses the look's own

When the floor plan changes, everyone keeps their desk if it still exists; the others move to a free one. The server does not
start on a plan with fewer desks than people who have one. Without these three fields, the office stays as it was before them.
The owners and the admins can move the furniture in the app ("Office", then "Decorate"). Each plan with each look keeps its own
decoration in the dataDir folder.

The server uses its own certificate; the app trusts it on the first connection and refuses it if it ever changes.
Keep the dataDir folder: it holds the accounts and the certificate.

Console commands (type them in the server window)
-------------------------------------------------
  op <name>         make an account an owner (an admin no other admin can change)
  deop <name>       remove owner
  kick <name>       drop the person's connections, sessions and computer access and free the desk (they can sign in again)
  ban <name>        kick and disable the account (they can't sign in)
  unban <name>      enable a banned account again, without a desk
  password <new>    set the office password
  password off      remove the office password
  stop              shut the server down
  help              list the commands


WorkForces Server (português)
=============================

Rode o escritório em qualquer máquina: inicie, abra a porta, e as pessoas entram pelo app do WorkForces com o IP e a porta.

Iniciar
-------
- Windows: dois cliques em start.cmd (ou rode num terminal).
- Linux: ./start.sh
A primeira execução cria o server.json com os valores padrão. Edite e reinicie para mudar as configurações.
Abra a porta (padrão 4600, TCP) no firewall e, para aceitar gente da internet, redirecione-a no roteador.

A voz usa a mesma porta e manda cerca de 50 kbit/s a cada pessoa que ouve alguém falando (oito pessoas falando juntas
na mesma sala: cerca de 3 Mbit/s de envio). O servidor nunca a grava.
Para falar, as pessoas precisam de uma versão do app com voz.

server.json
-----------
  "name"            o nome do escritório que aparece no app (1 a 40 caracteres), ou null
  "port"            a porta (padrão 4600)
  "officePassword"  pedida só para criar conta; null deixa qualquer um que alcance o servidor criar uma
  "admins"          os nomes das contas donas do escritório (OP): nenhum admin pode expulsá-las, bani-las ou rebaixá-las
                    (um nome ainda sem conta fica com quem criá-la primeiro; o log do servidor avisa)
  "dataDir"         onde ficam as contas e o certificado (relativo a esta pasta)
  "plan"            a planta: classic (Clássica, 8 mesas), compact (Compacta, 4), open (Aberta, 12) ou rooms (Salas, 10)
  "look"            paredes e móveis: corporate (Corporativo), studio (Estúdio) ou cozy (Acolhedor)
  "floor"           o piso da área das mesas: carpet-gray (carpete cinza), carpet-blue (carpete azul), concrete (cimento),
                    porcelain (porcelanato) ou wood (madeira); null usa o do visual

Quando a planta muda, cada um fica com a sua mesa se ela ainda existe; os outros passam para uma livre. O servidor não sobe
numa planta com menos mesas do que pessoas com mesa. Sem estes três campos, o escritório fica como era antes deles.
Os donos e os admins podem mudar os móveis pelo app ("Escritório", depois "Decorar"). Cada planta com cada visual guarda a
própria decoração na pasta dataDir.

O servidor usa um certificado próprio; o app confia nele na primeira conexão e recusa se ele mudar.
Guarde a pasta do dataDir: nela ficam as contas e o certificado.

Comandos do console (digite na janela do servidor)
--------------------------------------------------
  op <nome>         torna uma conta dona (um admin que nenhum outro admin pode mudar)
  deop <nome>       tira o dono
  kick <nome>       derruba as conexões, sessões e acessos dos computadores da pessoa e libera a mesa (ela pode entrar de novo)
  ban <nome>        expulsa e desativa a conta (a pessoa não entra mais)
  unban <nome>      reativa uma conta banida, sem mesa
  password <nova>   define a senha do escritório
  password off      tira a senha do escritório
  stop              desliga o servidor
  help              lista os comandos
