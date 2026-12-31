import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findGit, LineCounter } from "../src/agents/line-count.js";

let root: string;
let repo: string;
let clock: number;
let logs: string[];
const counters: LineCounter[] = [];

const git = (...args: string[]): string => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const put = (name: string, text: string): void => writeFileSync(join(repo, name), text);
const commit = (message: string): void => {
  git("add", "-A");
  git("commit", "-q", "-m", message);
};

function counter(extra: Partial<ConstructorParameters<typeof LineCounter>[0]> = {}): LineCounter {
  const made = new LineCounter({ git: () => findGit(process.env, process.platform), dir: join(root, "contagem"), log: (line) => logs.push(line), now: () => clock, ...extra });
  counters.push(made);
  return made;
}

/** O que mudou enquanto `work` rodava, com o agente aberto em `folder`. */
async function counted(work: () => void, folder = repo): Promise<{ added: number; removed: number } | null> {
  const lines = counter();
  await lines.start("a1", folder);
  work();
  return (await lines.end("a1")).change;
}

/** Cada arquivo do `.git`, com o conteúdo e a hora. */
function fingerprint(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => `${path} ${statSync(path).mtimeMs} ${createHash("sha1").update(readFileSync(path)).digest("hex")}`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wf-lines-"));
  repo = join(root, "loja");
  mkdirSync(repo);
  clock = 1_000_000;
  logs = [];
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Teste");
  git("config", "user.email", "teste@example.com");
  git("config", "core.autocrlf", "false");
  put("a.txt", "a\nb\nc\n");
  put("sai.txt", "q\nw\n");
  put(".gitignore", "*.log\n");
  commit("começo");
});

afterEach(() => {
  for (const made of counters.splice(0)) made.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("achar o git (#172)", () => {
  it("só em pasta absoluta do PATH: nunca na do projeto", () => {
    const seen: string[] = [];
    const look = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform, there: string) => findGit(env, platform, (path) => (seen.push(path), path === there));
    expect(look({ Path: ".;bin;C:\\Git\\cmd" }, "win32", "C:\\Git\\cmd\\git.exe")).toBe("C:\\Git\\cmd\\git.exe");
    expect(seen).toEqual(["C:\\Git\\cmd\\git.exe"]);
    expect(look({ PATH: ".:/usr/bin" }, "linux", "/usr/bin/git")).toBe("/usr/bin/git");
    expect(look({}, "linux", "/usr/bin/git")).toBeNull();
  });
});

describe("contar as linhas de um período (#172)", () => {
  it("linha trocada, arquivo novo, apagado e com acento no nome", async () => {
    expect(
      await counted(() => {
        put("a.txt", "a\nB\nc\nd\n");
        put("novo ç.txt", "1\n2\n");
        rmSync(join(repo, "sai.txt"));
      }),
    ).toEqual({ added: 4, removed: 3 });
  });

  it("nada mudou: zero", async () => {
    expect(await counted(() => {})).toEqual({ added: 0, removed: 0 });
  });

  it("o que já estava mudado antes do período não entra", async () => {
    put("a.txt", "a\nb\nc\nantes\n");
    put("rascunho.txt", "1\n2\n3\n");
    expect(await counted(() => appendFileSync(join(repo, "rascunho.txt"), "4\n"))).toEqual({ added: 1, removed: 0 });
  });

  it("commits no meio não apagam a conta, nem um branch novo no mesmo commit", async () => {
    expect(
      await counted(() => {
        git("switch", "-q", "-c", "vitrine");
        put("a.txt", "a\nb\nc\nd\n");
        commit("d");
        put("b.txt", "1\n");
        commit("b");
        git("commit", "-q", "--amend", "-m", "b de novo");
        appendFileSync(join(repo, "b.txt"), "2\n");
      }),
    ).toEqual({ added: 3, removed: 0 });
  });

  it("uma mudança do mesmo tamanho, logo depois do commit, é vista", async () => {
    const lines = counter();
    await lines.start("a1", repo);
    put("a.txt", "x\ny\nz\n");
    commit("igual no tamanho");
    put("a.txt", "x\nY\nz\n");
    expect((await lines.end("a1")).change).toEqual({ added: 3, removed: 3 });
  });

  it("com o agente aberto numa subpasta, conta o projeto inteiro", async () => {
    mkdirSync(join(repo, "sub"));
    expect(await counted(() => put("a.txt", "a\nb\nc\nd\n"), join(repo, "sub"))).toEqual({ added: 1, removed: 0 });
  });

  it("ficam de fora o ignorado, o binário e o maior que 2 MB, mesmo quando cresceu no meio ou entrou num commit", async () => {
    put("cresce.txt", "x\n".repeat(10));
    expect(
      await counted(() => {
        put("x.log", "1\n");
        writeFileSync(join(repo, "foto.bin"), Buffer.from([0, 1, 2, 10, 0, 10]));
        put("grande.txt", "linha\n".repeat(400_000));
        put("cresce.txt", "x\n".repeat(1_200_000));
        put("commit.txt", "linha\n".repeat(400_000));
        git("add", "commit.txt");
        git("commit", "-q", "-m", "grande");
        put("a.txt", "a\nb\nc\nd\n");
      }),
    ).toEqual({ added: 1, removed: 0 });
  });

  it("um repositório dentro do outro não atrapalha", async () => {
    expect(
      await counted(() => {
        mkdirSync(join(repo, "dentro"));
        execFileSync("git", ["init", "-q"], { cwd: join(repo, "dentro") });
        writeFileSync(join(repo, "dentro", "z.txt"), "1\n");
        put("a.txt", "a\nb\nc\nd\n");
      }),
    ).toEqual({ added: 1, removed: 0 });
  });

  it("arquivo que virou pasta, e pasta que virou arquivo", async () => {
    mkdirSync(join(repo, "pasta"));
    put("pasta/x.txt", "1\n2\n3\n");
    commit("pasta");
    expect(
      await counted(() => {
        rmSync(join(repo, "a.txt"));
        mkdirSync(join(repo, "a.txt"));
        put("a.txt/dentro.txt", "1\n");
        rmSync(join(repo, "pasta"), { recursive: true });
        put("pasta", "1\n2\n");
      }),
    ).toEqual({ added: 3, removed: 6 });
  });

  it("um arquivo com filtro (LFS, limpador de notebook) fica de fora: na foto ele não é o que o git guarda", async () => {
    put(".gitattributes", "*.csv filter=corta\n");
    git("config", "filter.corta.clean", "head -n 1");
    put("dados.csv", "1\n".repeat(1000));
    commit("dados");
    expect(
      await counted(() => {
        put("dados.csv", "1\n".repeat(999) + "2\n");
        put("novo.csv", "1\n2\n");
        put("a.txt", "a\nb\nc\nd\n");
      }),
    ).toEqual({ added: 1, removed: 0 });
  });

  it("repositório ainda sem commit: conta os arquivos novos", async () => {
    rmSync(join(repo, ".git"), { recursive: true, force: true });
    git("init", "-q");
    git("config", "user.name", "Teste");
    git("config", "user.email", "teste@example.com");
    expect(
      await counted(() => {
        put("novo.txt", "1\n2\n");
        commit("primeiro");
      }),
    ).toEqual({ added: 2, removed: 0 });
  });
});

describe("quando não dá para contar (#172)", () => {
  it("pasta sem git, pasta que não existe e computador sem git", async () => {
    const plain = join(root, "sem-git");
    mkdirSync(plain);
    expect(await counted(() => writeFileSync(join(plain, "x.txt"), "1\n"), plain)).toBeNull();
    expect(await counted(() => {}, join(root, "sumiu"))).toBeNull();
    const lines = counter({ git: () => null });
    await lines.start("a1", repo);
    expect(await lines.end("a1")).toEqual({ change: null, together: false });
  });

  it("trocar para outro commit, baixar mudanças, juntar um branch ou voltar atrás no meio", async () => {
    git("switch", "-q", "-c", "outro");
    put("b.txt", "1\n");
    commit("b");
    git("switch", "-q", "main");
    expect(await counted(() => git("switch", "-q", "outro"))).toBeNull();
    git("switch", "-q", "main");
    expect(await counted(() => git("merge", "-q", "--no-ff", "-m", "junta", "outro"))).toBeNull();
    expect(await counted(() => git("reset", "-q", "--hard", "HEAD~1"))).toBeNull();
    expect(await counted(() => git("pull", "-q", ".", "outro"))).toBeNull();
    // Foi e voltou: o que mudou lá não é do período.
    expect(
      await counted(() => {
        git("switch", "-q", "--detach", "HEAD~1");
        git("switch", "-q", "main");
      }),
    ).toBeNull();
  });

  it("repositório sem o diário do HEAD: vale comparar o commit", async () => {
    git("config", "core.logAllRefUpdates", "false");
    rmSync(join(repo, ".git", "logs"), { recursive: true, force: true });
    expect(await counted(() => put("a.txt", "a\nb\nc\nd\n"))).toEqual({ added: 1, removed: 0 });
    expect(await counted(() => commit("d"))).toBeNull();
  });

  it("end sem start", async () => {
    expect(await counter().end("a1")).toEqual({ change: null, together: false });
  });

  it("um git que demora demais: desiste da pasta, avisa uma vez e não chama de novo", async () => {
    let calls = 0;
    // No Linux, o git de verdade às vezes termina em menos de 1 ms: lá, um que só dorme.
    let git = findGit(process.env, process.platform);
    if (process.platform !== "win32") {
      git = join(root, "git-lento");
      writeFileSync(git, "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
    }
    const lines = counter({ git: () => (calls++, git), timeoutMs: 1 });
    await lines.start("a1", repo);
    expect((await lines.end("a1")).change).toBeNull();
    const before = calls;
    clock += 60_000;
    await lines.start("a1", repo);
    expect((await lines.end("a1")).change).toBeNull();
    expect(calls).toBe(before);
    expect(logs).toHaveLength(1);
    expect(logs[0]).not.toContain("loja");
    // Uma hora depois, tenta de novo (o app pode ficar dias aberto), sem repetir o aviso.
    clock += 60 * 60_000;
    await lines.start("a1", repo);
    expect((await lines.end("a1")).change).toBeNull();
    expect(calls).toBeGreaterThan(before);
    expect(logs).toHaveLength(1);
  });
});

describe("dois agentes (#172)", () => {
  it("juntos na mesma pasta, os dois ficam marcados; em pastas diferentes, ou um depois do outro, não", async () => {
    const lines = counter();
    await lines.start("a1", repo);
    await lines.start("a2", repo);
    put("a.txt", "a\nb\nc\nd\n");
    expect(await lines.end("a1")).toEqual({ change: { added: 1, removed: 0 }, together: true });
    expect(await lines.end("a2")).toEqual({ change: { added: 1, removed: 0 }, together: true });
    await lines.start("a1", repo);
    expect((await lines.end("a1")).together).toBe(false);

    const other = join(root, "outra");
    mkdirSync(other);
    execFileSync("git", ["init", "-q"], { cwd: other });
    await lines.start("a1", repo);
    await lines.start("a2", other);
    expect((await lines.end("a1")).together).toBe(false);
    expect((await lines.end("a2")).together).toBe(false);
  });

  it("quem volta a trabalhar logo depois aproveita a última foto", async () => {
    const lines = counter();
    await lines.start("a1", repo);
    await lines.end("a1");
    put("a.txt", "a\nb\nc\nd\n");
    clock += 5_000;
    await lines.start("a1", repo);
    expect((await lines.end("a1")).change).toEqual({ added: 1, removed: 0 });
    put("a.txt", "a\nb\nc\nd\ne\n");
    clock += 60_000;
    await lines.start("a1", repo);
    expect((await lines.end("a1")).change).toEqual({ added: 0, removed: 0 });
  });

  it("quem volta enquanto a foto do fim ainda sai não conta as mesmas linhas duas vezes", async () => {
    const lines = counter();
    await lines.start("a1", repo);
    put("a.txt", "a\nb\nc\nd\n");
    const first = lines.end("a1");
    await lines.start("a1", repo);
    put("a.txt", "a\nb\nc\nd\ne\n");
    expect((await first).change).toEqual({ added: 1, removed: 0 });
    expect((await lines.end("a1")).change).toEqual({ added: 1, removed: 0 });
  });

  it("começar de novo sem ter parado não recomeça a conta", async () => {
    const lines = counter();
    await lines.start("a1", repo);
    put("a.txt", "a\nb\nc\nd\n");
    clock += 60_000;
    await lines.start("a1", repo);
    expect((await lines.end("a1")).change).toEqual({ added: 1, removed: 0 });
  });
});

describe("o repositório não é tocado (#172)", () => {
  it("nenhum arquivo do .git muda, e nem filtro nem gancho rodam", async () => {
    const mark = join(root, "rodou").replaceAll("\\", "/");
    git("config", "filter.grava.clean", `sh -c 'echo x >> "${mark}"; cat'`);
    git("config", "filter.grava.required", "true");
    put(".gitattributes", "*.dat filter=grava\n");
    commit("atributos");
    const hook = join(repo, ".git", "hooks", "post-index-change");
    mkdirSync(join(repo, ".git", "hooks"), { recursive: true });
    writeFileSync(hook, `#!/bin/sh\necho x >> "${mark}"\n`);
    chmodSync(hook, 0o755);
    // O git novo também aceita ganchos escritos na configuração.
    git("config", "hook.meu gancho.event", "post-index-change");
    git("config", "hook.meu gancho.command", `echo x >> "${mark}"`);
    rmSync(mark, { force: true });
    put("x.dat", "1\n");
    const before = fingerprint(join(repo, ".git"));

    const lines = counter();
    await lines.start("a1", repo);
    put("x.dat", "1\n2\n");
    put("a.txt", "a\nb\nc\nd\n");
    expect((await lines.end("a1")).change).toEqual({ added: 1, removed: 0 });

    expect(fingerprint(join(repo, ".git"))).toEqual(before);
    expect(existsSync(mark)).toBe(false);
  });

  it("fechar apaga o que sobrou, e abrir limpa o que ficou de uma queda", async () => {
    const dir = join(root, "contagem");
    mkdirSync(join(dir, "velho"), { recursive: true });
    const lines = counter();
    expect(existsSync(join(dir, "velho"))).toBe(false);
    await lines.start("a1", repo);
    expect(readdirSync(dir).length).toBeGreaterThan(0);
    lines.close();
    expect(existsSync(dir)).toBe(false);
    expect((await lines.end("a1")).change).toBeNull();
  });
});
