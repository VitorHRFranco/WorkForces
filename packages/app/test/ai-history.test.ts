import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claudeProjectDir, hasClaudeConversation, hasConversation } from "../src/agents/ai-history.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "wf-claude-home-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("claudeProjectDir", () => {
  it("a pasta do Claude Code para um projeto: cada caractere que não é letra ou número vira hífen", () => {
    expect(claudeProjectDir("C:\\Projetos\\WorkForces", home, {})).toBe(join(home, ".claude", "projects", "C--Projetos-WorkForces"));
    expect(claudeProjectDir("C:\\x\\Meu Projeto Á", home, {})).toBe(join(home, ".claude", "projects", "C--x-Meu-Projeto--"));
  });

  it("CLAUDE_CONFIG_DIR muda a base", () => {
    expect(claudeProjectDir("C:\\a", home, { CLAUDE_CONFIG_DIR: join(home, "cfg") })).toBe(join(home, "cfg", "projects", "C--a"));
  });
});

describe("hasClaudeConversation", () => {
  it("só com algum .jsonl na pasta do projeto", () => {
    const folder = "C:\\x\\Meu Projeto";
    expect(hasClaudeConversation(folder, home, {})).toBe(false);
    const dir = join(home, ".claude", "projects", "C--x-Meu-Projeto");
    mkdirSync(dir, { recursive: true });
    expect(hasClaudeConversation(folder, home, {})).toBe(false);
    writeFileSync(join(dir, "memoria.md"), "x");
    expect(hasClaudeConversation(folder, home, {})).toBe(false);
    writeFileSync(join(dir, "abc.jsonl"), "{}");
    expect(hasClaudeConversation(folder, home, {})).toBe(true);
  });
});

describe("hasConversation: de cada IA (#9)", () => {
  it("codex sempre pode continuar: sem conversa na pasta, ele mesmo abre uma nova", () => {
    expect(hasConversation("codex", "C:\\x", home, {})).toBe(true);
  });

  it("gemini só com a pasta exata na lista do Antigravity; a de cima não serve, nem um arquivo estragado", () => {
    const cache = join(home, ".gemini", "antigravity-cli", "cache");
    expect(hasConversation("gemini", "C:\\x\\loja", home, {})).toBe(false);
    mkdirSync(cache, { recursive: true });
    const file = join(cache, "last_conversations.json");
    writeFileSync(file, JSON.stringify({ "C:\\x\\loja": "id" }));
    expect(hasConversation("gemini", "C:\\x\\loja", home, {})).toBe(true);
    expect(hasConversation("gemini", "C:\\x\\loja\\dentro", home, {})).toBe(false);
    expect(hasConversation("gemini", "toString", home, {})).toBe(false);
    writeFileSync(file, "{");
    expect(hasConversation("gemini", "C:\\x\\loja", home, {})).toBe(false);
  });
});
