// Agente de brinquedo dos testes E2E, no lugar do Claude Code: imprime uma sessão curta com um token falso, que a ponte
// precisa mascarar antes de mandar a tela ao escritório, e fica rodando até a ponte fechar. Cada linha digitada volta
// como "recebi: <linha>": é assim que o teste vê a digitação do painel do dono chegar ao agente. A linha "avisar" roda o
// hook de Stop que a ponte pôs no --settings, como o Claude faria ao terminar a vez (#72); sem ele, diz que terminou no
// próprio terminal, como o Codex e o Antigravity (#9), que com "perguntar" dizem que esperam uma permissão. "historico"
// enche o histórico do terminal, "aos poucos" escreve uma linha por vez, e "mouse" pede o mouse, como o Claude: conta os
// passos da roda e abre o item clicado (#170). "mudar" mexe em arquivos da pasta, como uma IA ao programar (#172).
import { exec } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
// A ponte também chama o programa da IA para ler a cota (#92): o Antigravity responde e sai; o Codex, aqui, não sabe dizer.
if (process.argv[2] === "usage") {
  const bucket = (id, window, left) => ({ id, window, remaining_fraction: left });
  const groups = [
    { buckets: [bucket("gemini-5h", "5h", 0.73), bucket("gemini-weekly", "weekly", 0.61)] },
    { buckets: [bucket("3p-5h", "5h", 1), bucket("3p-weekly", "weekly", 0.5)] },
  ];
  console.log(JSON.stringify({ command: { name: "usage", data: { groups } } }));
  process.exit(0);
}
if (process.argv[2] === "app-server") process.exit(1);
const ESC = String.fromCharCode(27);
const NEWLINE = String.fromCharCode(13, 10);
const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
const paint = (code, text) => `${ESC}[${code}m${text}${ESC}[0m`;
// Mesmo valor de FAKE_TOKEN em office.ts: ghp_ + 36 letras e números, como um token do GitHub.
const token = "ghp_" + "E2Etokendebrinquedo".padEnd(36, "0");

process.stdout.write(paint("1;36", "● agente de brinquedo") + NEWLINE);
process.stdout.write("lendo src/loja.ts" + NEWLINE);
process.stdout.write(`token de teste: ${token}` + NEWLINE);
process.stdout.write(paint("32", "pronto") + NEWLINE);
// O Enter chega como LF no Linux (o PTY troca o CR), como CR LF no Windows (o console em modo de linha) ou como CR sozinho
// (terminal em modo cru): os três fecham a linha. Um LF logo depois de um CR é o mesmo Enter, mesmo vindo noutro pedaço.
let pending = "";
let afterCarriageReturn = false;
/**
 * "medir" (#94): cada tecla volta na hora, numerada; "medir mexendo" redesenha a tela sem parar, como uma IA trabalhando. A
 * tecla "r" pede o mouse, e cada passo da roda também volta numerado (#170).
 */
let measuring = false;
let keys = 0;
let turns = 0;
let mouse = false;
let steps = 0;
let open = false;
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  if (mouse) return readMouse(chunk);
  if (measuring) return echoKeys(chunk);
  for (const char of chunk) {
    if (char === LF && afterCarriageReturn) {
      afterCarriageReturn = false;
      continue;
    }
    afterCarriageReturn = char === CR;
    if (char === CR || char === LF) {
      // Um pouco depois, como uma vez de verdade: dá tempo de o teste fechar o painel (com a aba aberta, o aviso já chega visto).
      if (pending === "avisar") setTimeout(finishTurn, 1_500);
      if (pending === "perguntar") setTimeout(() => report("blocked"), 1_500);
      if (pending === "cota") tellQuota();
      if (pending === "medir" || pending === "medir mexendo") startMeasuring(pending === "medir mexendo");
      if (pending === "historico") for (let i = 1; i <= 300; i++) process.stdout.write(`linha ${i}` + NEWLINE);
      if (pending === "aos poucos") slowly();
      if (pending === "mudar") changeFiles();
      process.stdout.write(`recebi: ${pending}` + NEWLINE);
      if (pending === "mouse") startMouse();
      pending = "";
    } else {
      pending += char;
    }
  }
});
setInterval(() => {}, 60_000);

/** Escreve uma linha por vez, por uns 12 segundos, como uma IA no meio da resposta. */
function slowly() {
  let line = 0;
  const timer = setInterval(() => {
    process.stdout.write(`trecho ${++line}` + NEWLINE);
    if (line === 80) clearInterval(timer);
  }, 150);
}

/** Pensa por uns 5 segundos e muda dois arquivos: 5 linhas a mais e 1 a menos. */
function changeFiles() {
  let step = 0;
  const timer = setInterval(() => {
    process.stdout.write(".");
    if (++step < 10) return;
    clearInterval(timer);
    writeFileSync("vitrine.txt", "um\ndois e meio\ntrês\nquatro\n");
    writeFileSync("novo.txt", "a\nb\nc\n");
    process.stdout.write(NEWLINE + "mudei 2 arquivos" + NEWLINE);
  }, 500);
}

function report(state) {
  process.stdout.write(`${ESC}]7501;state=${state}:app=falso${String.fromCharCode(7)}`);
}

function finishTurn() {
  const at = process.argv.indexOf("--settings");
  if (at < 0) {
    report("done");
    return;
  }
  const settings = JSON.parse(readFileSync(process.argv[at + 1], "utf8"));
  // Como o Claude: o comando do hook roda no bash (no Windows, o do Git), não no cmd.
  exec(settings.hooks.Stop[0].hooks[0].command, { shell: process.platform === "win32" ? "bash" : "/bin/sh" });
}

/** "cota" (#92): roda a linha de status do --settings, como o Claude depois de uma resposta. */
function tellQuota() {
  const settings = JSON.parse(readFileSync(process.argv[process.argv.indexOf("--settings") + 1], "utf8"));
  const inAnHour = Math.round(Date.now() / 1000) + 3600;
  const child = exec(settings.statusLine.command, { shell: process.platform === "win32" ? "bash" : "/bin/sh" });
  child.stdin.end(JSON.stringify({ rate_limits: { five_hour: { used_percentage: 63, resets_at: inAnHour }, seven_day: { used_percentage: 12, resets_at: inAnHour } } }));
}

function startMeasuring(moving) {
  measuring = true;
  process.stdin.setRawMode(true);
  process.stdout.write(`${ESC}[2J${ESC}[1;1Hmedindo`);
  if (!moving) return;
  let turn = 0;
  setInterval(() => {
    let out = "";
    turn++;
    for (let row = 5; row <= 24; row++) out += `${ESC}[${row};1H${paint(31 + ((row + turn) % 6), `volta ${turn} `.repeat(5))}`;
    process.stdout.write(out);
  }, 16);
}

function echoKeys(chunk) {
  if (chunk === "r") return void process.stdout.write(`${ESC}[?1000h${ESC}[?1006h${ESC}[2;1Hpronto para rolar`);
  const wheel = [...chunk.matchAll(new RegExp(`${ESC}\\[<6[45];\\d+;\\d+M`, "g"))];
  if (wheel.length > 0) return void process.stdout.write(wheel.map(() => `${ESC}[3;1Hrolagem ${++turns}: `).join(""));
  for (const char of chunk) process.stdout.write(`${ESC}[2;1Htecla ${++keys}:${char} `);
}

function startMouse() {
  mouse = true;
  process.stdin.setRawMode(true);
  process.stdout.write(`${ESC}[?1049h${ESC}[?1000h${ESC}[?1006h${ESC}[2J`);
  drawMouse();
}

/** O item fica na linha 4, a partir da coluna 11. */
function drawMouse() {
  const item = open ? "[-] item aberto " : "[+] item fechado";
  process.stdout.write(`${ESC}[1;1Hcom o mouse${ESC}[4;11H${item}${ESC}[6;1Hpassos: ${steps}   `);
}

function readMouse(chunk) {
  for (const [, button, col, row, end] of chunk.matchAll(new RegExp(`${ESC}\\[<(\\d+);(\\d+);(\\d+)([Mm])`, "g"))) {
    if (button === "64" || button === "65") steps += button === "64" ? -1 : 1;
    else if (button === "0" && end === "m" && Number(row) === 4 && Number(col) >= 11 && Number(col) <= 26) open = !open;
  }
  drawMouse();
}
