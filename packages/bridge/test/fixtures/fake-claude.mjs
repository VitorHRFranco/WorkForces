// Programa falso usado nos testes no lugar do Claude Code.
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
if (args.includes("--once")) {
  process.stdout.write("uma-vez\n");
  process.exit(5);
}

const fakeToken = "ghp_" + "a".repeat(36);
process.stdout.write(`\x1b[1;32mOLÁ_DO_FALSO\x1b[0m token=${fakeToken}\r\n`);
process.stdout.write(`args=${args.map((arg) => arg.replaceAll(" ", "_")).join("|")}\r\n`);
process.stdout.write(`agent=${process.env.WORKFORCES_AGENT_ID ?? "-"}\r\n`);
process.stdout.write(`hook=${process.env.WORKFORCES_HOOK ?? "-"}\r\n`);

// "mouse" (#170): pede o mouse e diz, em hexadecimal, o que chega dele.
let mouse = false;
process.stdin.on("data", (chunk) => {
  if (mouse) process.stdout.write(`rato:${chunk.toString("hex")}\r\n`);
});

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  // O estado que o Codex e o agy dizem no terminal (#9).
  const state = /^estado (\w+)/.exec(line.trim());
  if (state) process.stdout.write(`\x1b]7501;state=${state[1]}:app=falso:msg=c2VncmVkbw==\x07`);
  if (line.trim() === "sair") process.exit(7);
  if (line.trim() === "historico") for (let i = 1; i <= 100; i++) process.stdout.write(`linha ${i}\r\n`);
  if (line.trim() === "mouse") {
    process.stdin.setRawMode(true);
    process.stdout.write("\x1b[?1000h\x1b[?1006h");
    mouse = true;
  }
  process.stdout.write(`eco:${line.trim()}\r\n`);
});
