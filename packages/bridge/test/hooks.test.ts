import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hookSettings, hookSocketPath, runHookCommand, startHookListener } from "../src/claude/hooks.js";
import { Attention } from "../src/claude/attention.js";
import { PassThrough } from "node:stream";
import { main } from "../src/main.js";
import { waitUntil } from "./helpers/wait.js";

describe("hooks do Claude (#72)", () => {
  it("hookSettings: Stop e o pedido de permissão (o ocioso vem sempre depois de um Stop), assíncronos, caminhos entre aspas simples", () => {
    const json = JSON.parse(hookSettings("C:\\Program Files\\nodejs\\node.exe", "C:\\Users\\José Ávila\\WorkForces\\bridge\\cli.js", "win32"));
    const stop = json.hooks.Stop[0].hooks[0];
    const notify = json.hooks.Notification[0];
    expect(stop).toMatchObject({ type: "command", async: true });
    expect(stop.command).toBe("'C:/Program Files/nodejs/node.exe' 'C:/Users/José Ávila/WorkForces/bridge/cli.js' hook stop");
    expect(notify.matcher).toBe("permission_prompt|elicitation_dialog");
    expect(notify.hooks[0].command).toMatch(/ hook notify$/);
    expect(JSON.parse(hookSettings("/usr/bin/node", "/opt/wf/cli.js", "linux")).hooks.Stop[0].hooks[0].command).toBe("'/usr/bin/node' '/opt/wf/cli.js' hook stop");
  });

  it("um caminho com $, crase ou aspas não vira comando no sh", async () => {
    const { execFileSync } = await import("node:child_process");
    const command = JSON.parse(hookSettings("/bin/echo", "/home/a$(touch x)`y`/it's \"q\"/cli.js", "linux")).hooks.Stop[0].hooks[0].command as string;
    if (process.platform === "win32") return;
    expect(execFileSync("/bin/sh", ["-c", command], { encoding: "utf8" }).trim()).toBe("/home/a$(touch x)`y`/it's \"q\"/cli.js hook stop");
  });

  it("o comando hook do cli sai com 0 e calado, sem a ponte e com a ponte morta", async () => {
    for (const env of [{}, { WORKFORCES_HOOK: hookSocketPath(randomBytes(16).toString("hex")) }]) {
      const stdout = new PassThrough();
      const stderr = new PassThrough();
      let written = "";
      stdout.on("data", (chunk: Buffer) => (written += chunk.toString()));
      stderr.on("data", (chunk: Buffer) => (written += chunk.toString()));
      const code = await main({ argv: ["hook", "stop"], env, cwd: process.cwd(), io: { stdin: new PassThrough(), stdout, stderr }, platform: process.platform });
      expect(code).toBe(0);
      expect(written).toBe("");
    }
  });

  it("runHookCommand sem WORKFORCES_HOOK termina na hora", async () => {
    const started = Date.now();
    await runHookCommand("stop", {});
    expect(Date.now() - started).toBeLessThan(100);
  });

  it("runHookCommand com a ponte morta termina em menos de 1 s, sem erro", async () => {
    const started = Date.now();
    await runHookCommand("stop", { WORKFORCES_HOOK: hookSocketPath(randomBytes(16).toString("hex")) });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("o listener entende stop (terminou) e notify (esperando); o resto é ignorado", async () => {
    const events: [string, number | undefined][] = [];
    const listener = await startHookListener(hookSocketPath(randomBytes(16).toString("hex")), (kind, at) => events.push([kind, at]));
    try {
      await runHookCommand("stop", { WORKFORCES_HOOK: listener.path }, 1234);
      await runHookCommand("bobagem", { WORKFORCES_HOOK: listener.path });
      await runHookCommand("notify", { WORKFORCES_HOOK: listener.path });
      await waitUntil(() => events.length === 2);
      expect(events[0]).toEqual(["done", 1234]);
      // Sem hora explícita, a do início do processo do hook.
      expect(events[1]![0]).toBe("waiting");
      expect(Math.abs(events[1]![1]! - performance.timeOrigin)).toBeLessThan(2);
    } finally {
      listener.close();
    }
  });
});

describe("Attention: o aviso de um agente (#72)", () => {
  const setup = () => {
    const sent: (string | null)[] = [];
    const clock = { now: 100_000 };
    return { sent, clock, attention: new Attention((kind) => sent.push(kind), () => clock.now) };
  };

  it("o dono digitou depois de o Claude rodar o hook (já começou outra vez): o aviso atrasado é ignorado", () => {
    const { sent, clock, attention } = setup();
    attention.ownerInput();
    attention.status("working");
    clock.now += 2_000;
    attention.hook("done", 99_000);
    expect(sent).toEqual([]);
    // Uma vez rápida, que terminou logo depois da digitação, avisa.
    attention.hook("done", 100_500);
    expect(sent).toEqual(["done"]);
  });

  it("seen: o dono viu o aviso no app, e ele apaga sem contar como digitação", () => {
    const { sent, attention } = setup();
    attention.hook("waiting");
    attention.seen();
    expect(sent).toEqual(["waiting", null]);
    attention.hook("done");
    expect(sent).toEqual(["waiting", null, "done"]);
  });

  it("o hook liga o aviso uma vez por mudança", () => {
    const { sent, attention } = setup();
    attention.hook("done");
    attention.hook("done");
    attention.hook("waiting");
    expect(sent).toEqual(["done", "waiting"]);
    expect(attention.kind).toBe("waiting");
  });

  it("o resto da saída logo depois do Stop não apaga; voltar a trabalhar depois de parado apaga", () => {
    const { sent, attention } = setup();
    attention.hook("done");
    attention.status("working");
    expect(attention.kind).toBe("done");
    attention.status("idle");
    attention.status("working");
    expect(attention.kind).toBeNull();
    expect(sent).toEqual(["done", null]);
  });

  it("digitar no agente apaga o aviso; sem aviso, digitar não manda nada", () => {
    const { sent, clock, attention } = setup();
    attention.ownerInput();
    clock.now += 10_000;
    attention.hook("done");
    attention.ownerInput();
    expect(sent).toEqual(["done", null]);
  });
});
