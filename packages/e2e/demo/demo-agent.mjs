// Agente de brinquedo do GIF do README, no lugar do Claude Code: repete uma sessão curta, linha a linha, num projeto de
// brinquedo. O token falso do .env aparece mascarado no escritório (é a ponte que mascara).
const ESC = String.fromCharCode(27);
const NEWLINE = String.fromCharCode(13, 10);
const CLEAR = `${ESC}[2J${ESC}[H`;
const paint = (code, text) => `${ESC}[${code}m${text}${ESC}[0m`;
const token = "ghp_" + "toydemonstration".padEnd(36, "0");

const SESSION = [
  paint("1;36", "● toy agent") + paint("90", " · shop project"),
  "",
  paint("1", "> ") + "add the shopping cart",
  "",
  paint("90", "  reading ") + "src/shop.ts",
  paint("90", "  reading ") + "src/cart.ts",
  paint("33", "  editing ") + "src/cart.ts " + paint("32", "+24") + " " + paint("31", "-3"),
  paint("90", "  reading ") + ".env",
  `  GITHUB_TOKEN=${token}`,
  paint("90", "  running ") + "pnpm test",
  paint("32", "  ✓ 12 tests passed"),
  "",
  paint("1;32", "✓ done: cart with total and shipping"),
];
const LINE_MS = 450;
// A tela pronta fica um bom tempo antes de recomeçar: a gravação termina com a sessão inteira, não com a tela limpa.
const PAUSE_MS = 15000;

let next = 0;
function tick() {
  if (next === 0) process.stdout.write(CLEAR);
  process.stdout.write(SESSION[next] + NEWLINE);
  next = (next + 1) % SESSION.length;
  setTimeout(tick, next === 0 ? PAUSE_MS : LINE_MS);
}
tick();
