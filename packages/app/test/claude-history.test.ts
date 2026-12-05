import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claudeProjectDir, hasClaudeConversation } from "../src/agents/claude-history.js";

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
