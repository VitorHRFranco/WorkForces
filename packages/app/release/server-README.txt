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

server.json
-----------
  "name"            the office name shown in the app (1 to 40 characters), or null
  "port"            the port (default 4600)
  "officePassword"  asked only to create an account; null means anyone who reaches the server can create one
  "admins"          the account names that are admins (OP)
  "dataDir"         where the accounts and the certificate are kept (relative to this folder)

The server uses its own certificate; the app trusts it on the first connection and refuses it if it ever changes.
Keep the dataDir folder: it holds the accounts and the certificate.

Console commands (type them in the server window)
-------------------------------------------------
  op <name>         make an account an admin
  deop <name>       remove admin
  kick <name>       drop the person's connections and sessions (the account stays)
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

server.json
-----------
  "name"            o nome do escritório que aparece no app (1 a 40 caracteres), ou null
  "port"            a porta (padrão 4600)
  "officePassword"  pedida só para criar conta; null deixa qualquer um que alcance o servidor criar uma
  "admins"          os nomes das contas que são administradoras (OP)
  "dataDir"         onde ficam as contas e o certificado (relativo a esta pasta)

O servidor usa um certificado próprio; o app confia nele na primeira conexão e recusa se ele mudar.
Guarde a pasta do dataDir: nela ficam as contas e o certificado.

Comandos do console (digite na janela do servidor)
--------------------------------------------------
  op <nome>         torna uma conta administradora
  deop <nome>       tira o administrador
  kick <nome>       derruba as conexões e sessões da pessoa (a conta continua)
  password <nova>   define a senha do escritório
  password off      tira a senha do escritório
  stop              desliga o servidor
  help              lista os comandos
