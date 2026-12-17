import { describe, expect, it } from "vitest";
import { cmdArguments, comspec, quoteForCmd, resolveProgram } from "../src/claude/resolve.js";

const fakeFs = (...files: string[]) => {
  const set = new Set(files);
  return (path: string) => set.has(path);
};

describe("resolveProgram", () => {
  it("usa WORKFORCES_CLAUDE_BIN quando definido", () => {
    expect(resolveProgram("claude", ["-c"], { env: { WORKFORCES_CLAUDE_BIN: "/opt/fake" }, platform: "linux", isFile: fakeFs() })).toEqual({
      file: "/opt/fake",
      args: ["-c"],
      viaCmd: false,
    });
  });

  it("no Windows respeita a ordem do PATH, sem diferenciar maiúsculas no nome da variável", () => {
    const isFile = fakeFs("C:\\npm\\claude.cmd", "C:\\bin\\claude.exe");
    expect(resolveProgram("claude", ["-c"], { env: { Path: "C:\\npm;C:\\bin", PATHEXT: ".EXE;.CMD" }, platform: "win32", isFile })).toEqual({
      file: "C:\\npm\\claude.cmd",
      args: ["-c"],
      viaCmd: true,
    });
  });

  it("na mesma pasta prefere .exe ao .cmd", () => {
    const isFile = fakeFs("C:\\x\\claude.exe", "C:\\x\\claude.cmd");
    expect(resolveProgram("claude", [], { env: { PATH: "C:\\x", PATHEXT: ".COM;.EXE;.BAT;.CMD" }, platform: "win32", isFile })?.file).toBe(
      "C:\\x\\claude.exe",
    );
  });

  it("acha o shim do npm numa pasta com espaços", () => {
    const dir = "C:\\Users\\Nome Sobrenome\\AppData\\Roaming\\npm";
    const resolved = resolveProgram("claude", ["--resume"], { env: { PATH: dir }, platform: "win32", isFile: fakeFs(`${dir}\\claude.cmd`) });
    expect(resolved).toEqual({ file: `${dir}\\claude.cmd`, args: ["--resume"], viaCmd: true });
    expect(cmdArguments(resolved!)).toBe(`/d /s /c ""${dir}\\claude.cmd" --resume"`);
  });

  it("no Linux procura o executável sem extensão", () => {
    const isFile = fakeFs("/home/u/.local/bin/claude");
    expect(resolveProgram("claude", [], { env: { PATH: "/usr/bin:/home/u/.local/bin" }, platform: "linux", isFile })).toEqual({
      file: "/home/u/.local/bin/claude",
      args: [],
      viaCmd: false,
    });
  });

  it("no Linux, fora do PATH, tenta ~/.local/bin e ~/.claude/local, nessa ordem (#16)", () => {
    const env = { PATH: "/usr/bin", HOME: "/home/u" };
    expect(resolveProgram("claude", [], { env, platform: "linux", isFile: fakeFs("/home/u/.local/bin/claude", "/home/u/.claude/local/claude") })?.file).toBe("/home/u/.local/bin/claude");
    expect(resolveProgram("claude", [], { env, platform: "linux", isFile: fakeFs("/home/u/.claude/local/claude") })?.file).toBe("/home/u/.claude/local/claude");
    expect(resolveProgram("claude", [], { env, platform: "linux", isFile: fakeFs("/usr/bin/claude", "/home/u/.local/bin/claude") })?.file).toBe("/usr/bin/claude");
  });

  it("HOME relativo não vale, e no Windows o HOME não é tentado (#16)", () => {
    expect(resolveProgram("claude", [], { env: { PATH: "/usr/bin", HOME: "home/u" }, platform: "linux", isFile: fakeFs("home/u/.local/bin/claude") })).toBeNull();
    expect(resolveProgram("claude", [], { env: { PATH: "C:\bin", HOME: "/home/u" }, platform: "win32", isFile: fakeFs("/home/u/.local/bin/claude") })).toBeNull();
  });

  it("cada IA pelo seu programa, com a variável de teste e as pastas do instalador dela (#9)", () => {
    const win = { PATH: "C:\\bin", APPDATA: "C:\\Users\\u\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" };
    const npm = "C:\\Users\\u\\AppData\\Roaming\\npm\\codex.cmd";
    const agy = "C:\\Users\\u\\AppData\\Local\\agy\\bin\\agy.exe";
    expect(resolveProgram("codex", ["resume", "--last"], { env: win, platform: "win32", isFile: fakeFs(npm) })).toEqual({ file: npm, args: ["resume", "--last"], viaCmd: true });
    // O instalador oficial do Codex no Windows.
    const official = "C:\\Users\\u\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe";
    expect(resolveProgram("codex", [], { env: win, platform: "win32", isFile: fakeFs(official) })?.file).toBe(official);
    expect(resolveProgram("gemini", [], { env: win, platform: "win32", isFile: fakeFs(agy) })).toEqual({ file: agy, args: [], viaCmd: false });
    const linux = { PATH: "/usr/bin", HOME: "/home/u" };
    expect(resolveProgram("codex", [], { env: linux, platform: "linux", isFile: fakeFs("/home/u/.npm-global/bin/codex") })?.file).toBe("/home/u/.npm-global/bin/codex");
    expect(resolveProgram("gemini", [], { env: linux, platform: "linux", isFile: fakeFs("/home/u/.local/bin/agy") })?.file).toBe("/home/u/.local/bin/agy");
    expect(resolveProgram("codex", [], { env: { WORKFORCES_CODEX_BIN: "/opt/c", WORKFORCES_CLAUDE_BIN: "/opt/x" }, platform: "linux", isFile: fakeFs() })?.file).toBe("/opt/c");
    expect(resolveProgram("gemini", [], { env: { WORKFORCES_GEMINI_BIN: "/opt/g" }, platform: "linux", isFile: fakeFs() })?.file).toBe("/opt/g");
    // O `gemini` antigo não serve: quem atende é o `agy`.
    expect(resolveProgram("gemini", [], { env: linux, platform: "linux", isFile: fakeFs("/usr/bin/gemini") })).toBeNull();
  });

  it("devolve null quando não acha", () => {
    expect(resolveProgram("claude", [], { env: { PATH: "/usr/bin" }, platform: "linux", isFile: fakeFs() })).toBeNull();
  });
});

describe("quoteForCmd e comspec", () => {
  it("só põe aspas quando precisa", () => {
    expect(quoteForCmd("simples")).toBe("simples");
    expect(quoteForCmd("C:\\a\\b.cmd")).toBe("C:\\a\\b.cmd");
    expect(quoteForCmd("com espaço")).toBe('"com espaço"');
    expect(quoteForCmd('a"b')).toBe('"a""b"');
    expect(quoteForCmd("")).toBe('""');
  });

  it("usa ComSpec quando existe", () => {
    expect(comspec({ ComSpec: "C:\\Windows\\system32\\cmd.exe" })).toBe("C:\\Windows\\system32\\cmd.exe");
    expect(comspec({})).toBe("cmd.exe");
  });
});
