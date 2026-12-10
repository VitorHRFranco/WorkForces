import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hookSettings, hookSocketPath, runHookCommand, startHookListener } from "../src/claude/hooks.js";
import { Attention } from "../src/claude/attention.js";
import { waitUntil } from "./helpers/wait.js";

describe("hooks do Claude (#72)", () => {
  it("hookSettings: Stop e Notification (permissão e ocioso), assíncronos, com os caminhos entre aspas", () => {
    const json = JSON.parse(hookSettings("C:\\Program Files\\nodejs\\node.exe", "C:\\Users\\José Ávila\\WorkForces\\bridge\\cli.js", "win32"));
    const stop = json.hooks.Stop[0].hooks[0];
    const notify = json.hooks.Notification[0];
    expect(stop).toMatchObject({ type: "command", async: true });
    expect(stop.command).toBe('"C:/Program Files/nodejs/node.exe" "C:/Users/José Ávila/WorkForces/bridge/cli.js" hook stop');
    expect(notify.matcher).toBe("permission_prompt|idle_prompt");
    expect(notify.hooks[0].command).toMatch(/ hook notify$/);
    expect(JSON.parse(hookSettings("/usr/bin/node", "/opt/wf/cli.js", "linux")).hooks.Stop[0].hooks[0].command).toBe('"/usr/bin/node" "/opt/wf/cli.js" hook stop');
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
    const events: string[] = [];
    const listener = await startHookListener(hookSocketPath(randomBytes(16).toString("hex")), (kind) => events.push(kind));
    try {
      await runHookCommand("stop", { WORKFORCES_HOOK: listener.path });
      await runHookCommand("bobagem", { WORKFORCES_HOOK: listener.path });
      await runHookCommand("notify", { WORKFORCES_HOOK: listener.path });
      await waitUntil(() => events.length === 2);
      expect(events).toEqual(["done", "waiting"]);
    } finally {
      listener.close();
    }
  });
});

describe("Attention: o aviso de um agente (#72)", () => {
  const setup = () => {
    const sent: (string | null)[] = [];
    return { sent, attention: new Attention((kind) => sent.push(kind)) };
  };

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
    const { sent, attention } = setup();
    attention.ownerInput();
    attention.hook("done");
    attention.ownerInput();
    expect(sent).toEqual(["done", null]);
  });
});
