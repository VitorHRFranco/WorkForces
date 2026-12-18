import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { FAKE_TOKEN } from "../test/support/office.js";

/**
 * Base das cenas do README (#48, #56): cada `<cena>.capture.ts` grava a página do app pelo screencast do Chromium, e
 * tools/demo/make_gif.py monta o GIF a partir dos quadros. Os quadros ficam fora do repositório, em WF_DEMO_DIR (padrão:
 * <temp>/wf-demo/<cena>).
 */
export const DEMO_DIR = process.env.WF_DEMO_DIR ?? join(tmpdir(), "wf-demo");

/** O último quadro fica parado um pouco: o GIF pausa no fim antes de recomeçar. */
const LAST_FRAME_MS = 3_000;

/** Tamanho da página nas gravações: o mapa cabe ao lado do painel do terminal (760 px). */
export const SCENE_SIZE = { width: 1280, height: 720 };

/** Trecho que o GIF toca mais rápido: a caminhada, ou a espera pelo agente. */
export type Mark = "walk" | "wait" | null;

/**
 * Qual agente aparece nas cenas: "claude" é o Claude Code instalado (gravação local, no PC do dono do repositório); "toy"
 * é o agente de brinquedo (o padrão, e o do CI, que não tem conta do Claude).
 */
export function demoAi(): "claude" | "toy" {
  return process.env.WF_DEMO_AI === "claude" ? "claude" : "toy";
}

/**
 * O projeto de brinquedo que os agentes abrem, recriado a cada gravação. Fora da pasta do usuário, porque o Claude Code
 * mostra a pasta em que está; o `config.env` tem o token de brinquedo do e2e, que o escritório mascara.
 */
export function toyProject(name = "loja"): string {
  const dir = process.platform === "win32" ? `C:\\wf-demo\\${name}` : join(tmpdir(), "wf-demo", name);
  rmSync(dir, { recursive: true, force: true });
  // As conversas que as gravações anteriores deixaram no Claude Code: sem elas, o app não continua uma conversa velha.
  forgetConversations(dir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "README.md"), "# loja\n\nA tiny online shop: cart and shipping.\n");
  writeFileSync(
    join(dir, "cart.js"),
    [
      "// Shipping is free from 100 up.",
      "export function shipping(total) {",
      "  if (total > 100) return 0;",
      "  return 12.5;",
      "}",
      "",
      "export function cartTotal(items) {",
      "  return items.reduce((sum, item) => sum + item.price * item.qty, 0);",
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(join(dir, "config.env"), `SHOP_NAME=loja\nGITHUB_TOKEN=${FAKE_TOKEN}\n`);
  return dir;
}

/**
 * As conversas que as gravações anteriores deixaram nessa pasta de brinquedo, no Claude Code e no Codex: o app continua a
 * última conversa da pasta, e a cena precisa começar do zero. Só as da pasta de brinquedo; nenhuma outra é tocada.
 */
function forgetConversations(dir: string): void {
  const claudeHome = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
  rmSync(join(claudeHome, "projects", dir.replace(/[^A-Za-z0-9]/g, "-")), { recursive: true, force: true });
  const sessions = join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "sessions");
  if (!existsSync(sessions)) return;
  for (const name of readdirSync(sessions, { recursive: true }) as string[]) {
    if (!name.endsWith(".jsonl")) continue;
    const file = join(sessions, name);
    const first = readFileSync(file, "utf8").split("\n", 1)[0] ?? "";
    try {
      if ((JSON.parse(first) as { payload?: { cwd?: string } }).payload?.cwd === dir) rmSync(file);
    } catch {
      // Uma linha que não é JSON não é uma sessão: fica.
    }
  }
}

/** Gravando num PC de alguém: a janela vai para o monitor que não é o principal (se houver), sem atrapalhar o principal. */
export async function toSecondMonitor(app: ElectronApplication, size = SCENE_SIZE): Promise<void> {
  await app.evaluate(({ BrowserWindow, screen }, s) => {
    const other = screen.getAllDisplays().find((display) => display.id !== screen.getPrimaryDisplay().id);
    const win = BrowserWindow.getAllWindows()[0];
    if (other && win) win.setPosition(other.workArea.x + 20, other.workArea.y + 20);
    // Noutra escala de tela, o Windows muda o tamanho da janela ao trocar de monitor: o tamanho da gravação volta aqui.
    win?.setContentSize(s.width, s.height);
  }, size);
}

/** O README principal é em inglês (#41): o login do e2e é em português, e o app troca de idioma ao vivo. */
export async function english(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { workforces: { language: { set(lang: "en"): Promise<unknown> } } }).workforces.language.set("en"));
}

export interface Recording {
  /** Marca os próximos quadros: "walk" e "wait" tocam mais rápido no GIF; null volta ao tempo real. */
  mark(kind: Mark): void;
  /** Para de gravar e grava o timing.json; devolve quantos quadros. */
  stop(): Promise<number>;
}

/** Grava a página até `stop()`: quadros mandados pelo próprio Chromium, com a hora de cada um. */
export async function recordScene(page: Page, name: string): Promise<Recording> {
  const frames = join(DEMO_DIR, name);
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const taken: { file: string; at: number; mark: Mark }[] = [];
  let current: Mark = null;
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = `${String(taken.length).padStart(4, "0")}.png`;
    writeFileSync(join(frames, file), Buffer.from(data, "base64"));
    taken.push({ file, at: (metadata.timestamp ?? Date.now() / 1000) * 1000, mark: current });
    void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  return {
    mark(kind) {
      current = kind;
    },
    async stop() {
      await cdp.send("Page.stopScreencast");
      await cdp.detach();
      const timing = taken.map((frame, i) => ({
        file: frame.file,
        ms: Math.round(i + 1 < taken.length ? taken[i + 1]!.at - frame.at : LAST_FRAME_MS),
        mark: frame.mark,
      }));
      writeFileSync(join(frames, "timing.json"), JSON.stringify(timing));
      console.log(`${name}: ${taken.length} quadros em ${frames}`);
      return taken.length;
    },
  };
}
