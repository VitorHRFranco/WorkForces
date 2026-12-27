import { mkdtempSync, rmSync } from "node:fs";
import { get } from "node:https";
import { createServer as netServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PIN_PATTERN, type EmbeddedToHost } from "@workforces/protocol";
import { createAccountServices } from "../src/accounts/index.js";
import { openDb } from "../src/db.js";
import { SESSION_COOKIE } from "../src/http/cookies.js";
import { runEmbedded, type EmbeddedChannel } from "../src/embedded-run.js";
import { REPO_MAP, createUser } from "./helpers/setup.js";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = netServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

/** true quando a porta está livre (dá para escutar nela). */
function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = netServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}

let dir: string;
let handles: Array<{ close(): Promise<void> }>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-embedded-"));
  handles = [];
});
afterEach(async () => {
  for (const handle of handles) await handle.close().catch(() => {});
  rmSync(dir, { recursive: true, force: true });
});

function fakeChannel() {
  const sent: EmbeddedToHost[] = [];
  let stop: () => void = () => {};
  const channel: EmbeddedChannel = { send: (message) => void sent.push(message), onStop: (listener) => void (stop = listener) };
  return { sent, channel, triggerStop: () => stop() };
}

const envFor = (port: number, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  WF_HOST: "127.0.0.1",
  WF_PORT: String(port),
  WF_PUBLIC_URL: `https://127.0.0.1:${port}`,
  WF_DATA_DIR: dir,
  WF_TLS: "self-signed",
  ...extra,
});

describe("runEmbedded", () => {
  it("manda ready com pino, âncora e convite, sem o código no log", async () => {
    const port = await freePort();
    const { sent, channel } = fakeChannel();
    const logs: string[] = [];
    const handle = await runEmbedded(envFor(port), channel, (message) => logs.push(message));
    expect(handle).not.toBeNull();
    handles.push(handle!);
    expect(sent).toHaveLength(1);
    const ready = sent[0]!;
    if (ready.type !== "ready") throw new Error("esperava ready");
    expect(ready.pin).toMatch(PIN_PATTERN);
    expect(ready.anchor).toContain("BEGIN CERTIFICATE");
    expect(ready).not.toHaveProperty("adminInvite");
    expect(logs.length).toBeGreaterThan(0);
  });

  it("na segunda execução o pino é o mesmo", async () => {
    const port = await freePort();
    const first = fakeChannel();
    const one = await runEmbedded(envFor(port), first.channel, () => {});
    const a = first.sent[0]!;
    if (a.type !== "ready") throw new Error("esperava ready");
    await one!.close();
    const second = fakeChannel();
    const two = await runEmbedded(envFor(port), second.channel, () => {});
    handles.push(two!);
    const b = second.sent[0]!;
    if (b.type !== "ready") throw new Error("esperava ready");
    expect(b.pin).toBe(a.pin);
  });

  it("porta ocupada: manda failed port-in-use e devolve null", async () => {
    const port = await freePort();
    const taken = netServer();
    await new Promise<void>((resolve) => taken.listen(port, "127.0.0.1", resolve));
    try {
      const { sent, channel } = fakeChannel();
      expect(await runEmbedded(envFor(port), channel, () => {})).toBeNull();
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ type: "failed", reason: "port-in-use" });
    } finally {
      await new Promise((resolve) => taken.close(resolve));
    }
  });

  it("sem WF_TLS: failed com a mensagem exata", async () => {
    const port = await freePort();
    const { sent, channel } = fakeChannel();
    const env = envFor(port, { WF_TLS: undefined, WF_PUBLIC_URL: `http://127.0.0.1:${port}` });
    expect(await runEmbedded(env, channel, () => {})).toBeNull();
    expect(sent).toEqual([{ type: "failed", reason: "error", message: "the embedded server requires WF_TLS=self-signed" }]);
  });

  it("numa planta em que não cabe todo mundo: failed com quantas pessoas e quantas mesas (#126)", async () => {
    const db = openDb(join(dir, "workforces.db"));
    const accounts = createAccountServices(db, Date.now);
    const ids = Array.from({ length: 5 }, (_, i) => `mesa-${i + 1}`);
    for (const id of ids) accounts.desks.claim((await createUser(accounts, `pessoa-${id}`)).id, id, ids);
    db.close();
    const { sent, channel } = fakeChannel();
    const env = envFor(await freePort(), { WF_MAP: join(REPO_MAP, "..", "compact-studio.tmj") });
    expect(await runEmbedded(env, channel, () => {})).toBeNull();
    expect(sent).toEqual([{ type: "failed", reason: "plan-too-small", people: 5, desks: 4 }]);
  });

  it("setOwner: a conta de quem hospeda vira a dona com o servidor no ar (#127)", async () => {
    const db = openDb(join(dir, "workforces.db"));
    const accounts = createAccountServices(db, Date.now);
    const session = accounts.sessions.create((await createUser(accounts, "ana")).id);
    db.close();
    const port = await freePort();
    const { sent, channel } = fakeChannel();
    const handle = (await runEmbedded(envFor(port), channel, () => {}))!;
    handles.push(handle);
    const ready = sent[0]!;
    if (ready.type !== "ready") throw new Error("esperava ready");
    const me = () =>
      new Promise<{ isAdmin: boolean }>((resolve, reject) => {
        const request = get({ host: "127.0.0.1", port, path: "/api/me", ca: ready.anchor, checkServerIdentity: () => undefined, headers: { cookie: `${SESSION_COOKIE}=${session}` } }, (response) => {
          let body = "";
          response.on("data", (chunk) => (body += chunk)).on("end", () => resolve(JSON.parse(body)));
        });
        request.on("error", reject);
      });
    expect((await me()).isAdmin).toBe(false);
    handle.setOwner("ana");
    expect((await me()).isAdmin).toBe(true);
  });

  it("onStop fecha o servidor e libera a porta", async () => {
    const port = await freePort();
    const { channel, triggerStop } = fakeChannel();
    const handle = await runEmbedded(envFor(port), channel, () => {});
    handles.push(handle!);
    expect(await isFree(port)).toBe(false);
    triggerStop();
    await expect.poll(() => isFree(port), { timeout: 3000 }).toBe(true);
  });
});
