import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPageHandler } from "../src/page/handler.js";
import type { ForwardTarget } from "../src/state.js";
import { setAppLanguage } from "../src/i18n.js";

// Estes testes conferem as mensagens em português (o app segue o idioma escolhido; o padrão é o inglês).
setAppLanguage("pt-BR");

let clientDir: string;
const target: ForwardTarget = { url: "https://escritorio.exemplo", session: "s1", anchor: null };

beforeEach(() => {
  clientDir = mkdtempSync(join(tmpdir(), "wf-handler-"));
  writeFileSync(join(clientDir, "index.html"), "<html>INDEX</html>");
});

afterEach(() => rmSync(clientDir, { recursive: true, force: true }));

function setup(reply: () => Response = () => new Response("{}"), current: ForwardTarget | null = target) {
  const fetchImpl = vi.fn(async () => reply());
  const onAuth = vi.fn();
  const onUnauthorized = vi.fn();
  const handler = createPageHandler({ clientDir, target: () => current, onAuth, onUnauthorized, fetchImpl: fetchImpl as unknown as typeof fetch });
  return { handler, fetchImpl, onAuth, onUnauthorized };
}

describe("createPageHandler", () => {
  it("/api e /map vão ao escritório; o resto é arquivo", async () => {
    const { handler, fetchImpl } = setup();
    await handler(new Request("app://workforces/api/me"));
    await handler(new Request("app://workforces/map/map.tmj"));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const index = await handler(new Request("app://workforces/"));
    expect(await index.text()).toBe("<html>INDEX</html>");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("sem escritório aberto dá 409", async () => {
    const { handler, fetchImpl } = setup(undefined, null);
    const res = await handler(new Request("app://workforces/api/me"));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Nenhum escritório aberto." });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("outro host dá 404", async () => {
    const { handler, fetchImpl } = setup();
    const res = await handler(new Request("app://outro/api/me"));
    expect(res.status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("barra invertida nunca chega ao escritório", async () => {
    const { handler, fetchImpl } = setup();
    for (const path of ["/api\\..\\..\\x", "/api/%5c..%5cx", "/map/%5Cx"]) {
      expect((await handler(new Request(`app://workforces${path}`))).status, path).toBe(404);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("resposta atrasada do escritório antigo não mexe na sessão do novo", async () => {
    const other: ForwardTarget = { url: "https://outro.exemplo", session: null, anchor: null };
    for (const late of [
      () => new Response("{}", { headers: { "set-cookie": "wf_session=tokenA; Path=/" } }),
      () => new Response("{}", { status: 401 }),
    ]) {
      let current: ForwardTarget | null = target;
      const onAuth = vi.fn();
      const onUnauthorized = vi.fn();
      const fetchImpl = (async () => {
        current = other;
        return late();
      }) as unknown as typeof fetch;
      const handler = createPageHandler({ clientDir, target: () => current, onAuth, onUnauthorized, fetchImpl });
      await handler(new Request("app://workforces/api/me"));
      expect(onAuth).not.toHaveBeenCalled();
      expect(onUnauthorized).not.toHaveBeenCalled();
    }
  });

  it("resposta atrasada da conta anterior no mesmo escritório não troca nem apaga a sessão da nova", async () => {
    const ana: ForwardTarget = { url: "https://escritorio.exemplo", session: "sessao-ana", anchor: null };
    const bia: ForwardTarget = { url: "https://escritorio.exemplo", session: "sessao-bia", anchor: null };
    for (const late of [
      () => new Response('{"name":"ana"}', { headers: { "content-type": "application/json", "set-cookie": "wf_session=sessao-ana; Path=/" } }),
      () => new Response("{}", { status: 401 }),
    ]) {
      let current: ForwardTarget | null = ana;
      let reply!: (response: Response) => void;
      const onAuth = vi.fn();
      const onUnauthorized = vi.fn();
      const fetchImpl = (() => new Promise<Response>((resolve) => (reply = resolve))) as unknown as typeof fetch;
      const handler = createPageHandler({ clientDir, target: () => current, onAuth, onUnauthorized, fetchImpl });
      const pending = handler(new Request("app://workforces/api/me"));
      await vi.waitFor(() => expect(reply).toBeDefined());
      current = bia;
      reply(late());
      await pending;
      expect(onAuth).not.toHaveBeenCalled();
      expect(onUnauthorized).not.toHaveBeenCalled();
    }
  });

  it("gravar a sessão falhar não estraga a resposta que o escritório deu", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const fetchImpl = (async () => new Response('{"name":"ana"}', { headers: { "content-type": "application/json", "set-cookie": "wf_session=tok; Path=/" } })) as unknown as typeof fetch;
      const onAuth = vi.fn(() => {
        throw Object.assign(new Error("operation not permitted, rename"), { code: "EPERM" });
      });
      const handler = createPageHandler({ clientDir, target: () => ({ url: "https://escritorio.exemplo", session: null, anchor: null }), onAuth, onUnauthorized: vi.fn(), fetchImpl });
      const res = await handler(new Request("app://workforces/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
      expect(onAuth).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ name: "ana" });
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("login e 401 chegam ao estado", async () => {
    const login = setup(() => new Response('{"name":"ana"}', { headers: { "content-type": "application/json", "set-cookie": "wf_session=tok; Path=/; HttpOnly" } }));
    await login.handler(new Request("app://workforces/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(login.onAuth).toHaveBeenCalledWith({ session: "tok", userName: "ana" });
    expect(login.onUnauthorized).not.toHaveBeenCalled();

    const expired = setup(() => new Response("{}", { status: 401 }));
    await expired.handler(new Request("app://workforces/api/me"));
    expect(expired.onUnauthorized).toHaveBeenCalledTimes(1);
    expect(expired.onAuth).not.toHaveBeenCalled();
  });
});

describe("createPageHandler — troca de nome", () => {
  it("o PUT /api/me/name que deu certo avisa o nome novo", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"id":1,"name":"Chefe","isAdmin":false}', { headers: { "content-type": "application/json" } }));
    const onRenamed = vi.fn();
    const handler = createPageHandler({ clientDir, target: () => target, onAuth: vi.fn(), onUnauthorized: vi.fn(), onRenamed, fetchImpl: fetchImpl as unknown as typeof fetch });
    await handler(new Request("app://workforces/api/me/name", { method: "PUT", headers: { "content-type": "application/json" }, body: '{"name":"Chefe"}' }));
    expect(onRenamed).toHaveBeenCalledWith("Chefe");
  });
});
