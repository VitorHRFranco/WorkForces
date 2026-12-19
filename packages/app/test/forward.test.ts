import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { checkReachable, forwardToOffice, MAX_FORWARD_BYTES, sessionFromSetCookie } from "../src/net/forward.js";
import { setAppLanguage } from "../src/i18n.js";

// Estes testes conferem as mensagens em português (o app segue o idioma escolhido; o padrão é o inglês).
setAppLanguage("pt-BR");

interface Seen {
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
}
interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
}

const servers: Server[] = [];

async function fakeOffice(reply: Reply = {}): Promise<{ base: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      seen.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      res.writeHead(reply.status ?? 200, reply.headers ?? {});
      res.end(reply.body ?? "");
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

async function closedPort(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${port}`;
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (s) =>
        new Promise<void>((resolve) => {
          s.closeAllConnections();
          s.close(() => resolve());
        }),
    ),
  );
});

describe("forwardToOffice", () => {
  it("repassa ao escritório com Bearer, só o caminho e a busca", async () => {
    const { base, seen } = await fakeOffice();
    await forwardToOffice({ url: base, session: "s1", anchor: null }, new Request("app://workforces/api/me?x=1", { headers: { cookie: "a=b", origin: "app://workforces" } }));
    expect(seen[0].url).toBe("/api/me?x=1");
    expect(seen[0].headers.authorization).toBe("Bearer s1");
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(seen[0].headers.origin).toBeUndefined();
  });

  it("o Set-Cookie vira a sessão e nunca chega à página", async () => {
    const { base } = await fakeOffice({
      headers: { "content-type": "application/json", "set-cookie": "wf_session=abc%2Fd; Path=/; HttpOnly; SameSite=Lax; Max-Age=1209600" },
      body: '{"id":1,"name":"ana","isAdmin":false}',
    });
    const out = await forwardToOffice({ url: base, session: null, anchor: null }, new Request("app://workforces/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(out.auth).toEqual({ session: "abc/d", userName: "ana" });
    expect(out.response.headers.get("set-cookie")).toBeNull();
    expect(await out.response.json()).toMatchObject({ name: "ana" });
    expect(out.response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(out.response.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  });

  it("o POST leva o corpo e o content-type", async () => {
    const { base, seen } = await fakeOffice();
    await forwardToOffice({ url: base, session: "s1", anchor: null }, new Request("app://workforces/api/x", { method: "POST", headers: { "content-type": "application/json" }, body: '{"name":"ana"}' }));
    expect(seen[0].body).toBe('{"name":"ana"}');
    expect(seen[0].headers["content-type"]).toBe("application/json");
  });

  it("no escritório deste computador, o /api/join sem senha do escritório leva a guardada (#46)", async () => {
    const { base, seen } = await fakeOffice();
    const target = { url: base, session: null, anchor: null, officePassword: "segredo" };
    const join = (body: string, path = "/api/join") => forwardToOffice(target, new Request(`app://workforces${path}`, { method: "POST", headers: { "content-type": "application/json" }, body }));
    await join('{"name":"ana","password":"senha-forte-123"}');
    expect(JSON.parse(seen[0].body)).toEqual({ name: "ana", password: "senha-forte-123", officePassword: "segredo" });
    await join('{"name":"ana","password":"senha-forte-123","officePassword":"outra"}');
    expect(JSON.parse(seen[1].body)).toMatchObject({ officePassword: "outra" });
    await join('{"name":"ana","password":"senha-forte-123"}', "/api/login");
    expect(JSON.parse(seen[2].body)).not.toHaveProperty("officePassword");
    await join("não é json");
    expect(seen[3].body).toBe("não é json");
  });

  it("cookie apagado vira logout", async () => {
    const { base } = await fakeOffice({ headers: { "set-cookie": "wf_session=; Path=/; Max-Age=0" } });
    const out = await forwardToOffice({ url: base, session: "s1", anchor: null }, new Request("app://workforces/api/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(out.auth).toEqual({ session: null, userName: null });
  });

  it("401 com sessão avisa que expirou; sem sessão, não", async () => {
    const { base } = await fakeOffice({ status: 401, body: "{}" });
    const withSession = await forwardToOffice({ url: base, session: "s1", anchor: null }, new Request("app://workforces/api/me"));
    const without = await forwardToOffice({ url: base, session: null, anchor: null }, new Request("app://workforces/api/me"));
    expect(withSession.unauthorized).toBe(true);
    expect(without.unauthorized).toBe(false);
  });

  it("o pedido nunca sai do endereço do escritório", async () => {
    const target = { url: "https://escritorio.exemplo", session: "s1", anchor: null };
    // Quantas chamadas cada caminho faz: o que sai do prefixo /api nem é pedido; o resto vai uma vez, à mesma origem.
    const expected: Record<string, number> = { "//outro.exemplo/api/x": 0, "/api/..%2f..%2fx": 1, "/api/x?y=//outro.exemplo": 1 };
    for (const path of Object.keys(expected)) {
      const called: string[] = [];
      const spy = (async (input: URL | string) => {
        called.push(String(input));
        return new Response("{}");
      }) as typeof fetch;
      await forwardToOffice(target, new Request(`app://workforces${path}`), spy);
      expect(called.length, path).toBe(expected[path]);
      for (const url of called) expect(new URL(url).origin, path).toBe(new URL(target.url).origin);
    }
  });

  it("escritório fora do ar dá 502 com o que fazer", async () => {
    const url = await closedPort();
    const out = await forwardToOffice({ url, session: "s1", anchor: null }, new Request("app://workforces/api/me"));
    expect(out.response.status).toBe(502);
    const body = (await out.response.json()) as { error: string };
    expect(body.error).toContain(new URL(url).host);
    expect(body.error).toContain("não respondeu. Confira a conexão e tente de novo.");
  });

  it("certificado não confiável dá 502 dizendo que é o certificado, não a VPN", async () => {
    for (const code of ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "SELF_SIGNED_CERT_IN_CHAIN", "CERT_NOT_YET_VALID"]) {
      const rejecting = (async () => {
        throw new TypeError("fetch failed", { cause: Object.assign(new Error("certificado"), { code }) });
      }) as typeof fetch;
      const out = await forwardToOffice({ url: "https://escritorio.exemplo", session: "s1", anchor: null }, new Request("app://workforces/api/me"), rejecting);
      expect(out.response.status, code).toBe(502);
      const body = (await out.response.json()) as { error: string };
      expect(body.error, code).toContain("O certificado de escritorio.exemplo não é confiável");
      expect(body.error, code).not.toContain("VPN");
    }
  });

  it("certificado vencido ou de outro endereço diz isso, e não manda confiar de novo (#19)", async () => {
    const rejectWith = (code: string) =>
      (async () => {
        throw new TypeError("fetch failed", { cause: { code } });
      }) as typeof fetch;
    const errorFor = async (code: string) =>
      ((await (await forwardToOffice({ url: "https://escritorio.exemplo", session: "s1", anchor: null }, new Request("app://workforces/api/me"), rejectWith(code))).response.json()) as { error: string }).error;
    expect(await errorFor("CERT_HAS_EXPIRED")).toBe("O certificado de escritorio.exemplo venceu. Quem hospeda o escritório precisa renová-lo.");
    expect(await errorFor("ERR_TLS_CERT_ALTNAME_INVALID")).toBe("O certificado de escritorio.exemplo é de outro endereço. Confira o endereço ou entre pelo que o escritório usa.");
  });

  it("com âncora, erro de certificado diz que o certificado mudou; sem âncora, que não é confiável; os dois mandam entrar de novo", async () => {
    const rejecting = (async () => {
      throw new TypeError("fetch failed", { cause: { code: "DEPTH_ZERO_SELF_SIGNED_CERT" } });
    }) as typeof fetch;
    const request = () => new Request("app://workforces/api/me");
    const pinned = await forwardToOffice({ url: "https://escritorio.exemplo", session: "s1", anchor: "PEM" }, request(), rejecting);
    expect(pinned.response.status).toBe(502);
    expect(await pinned.response.json()).toEqual({ error: "O certificado de escritorio.exemplo mudou desde que você entrou. Se confiar nele, entre de novo por “Entrar num escritório”." });
    const plain = await forwardToOffice({ url: "https://escritorio.exemplo", session: "s1", anchor: null }, request(), rejecting);
    expect(await plain.response.json()).toEqual({
      error: "O certificado de escritorio.exemplo não é confiável neste computador. Entre de novo por “Entrar num escritório”.",
    });
  });

  it("resposta grande demais dá 502, pelo content-length ou pelo que chegou", async () => {
    const declared = (async () => new Response("{}", { headers: { "content-length": String(MAX_FORWARD_BYTES + 1) } })) as typeof fetch;
    const streamed = (async () => new Response(new Uint8Array(MAX_FORWARD_BYTES + 1))) as typeof fetch;
    for (const fetchImpl of [declared, streamed]) {
      const out = await forwardToOffice({ url: "https://escritorio.exemplo", session: "s1", anchor: null }, new Request("app://workforces/map/map.tmj"), fetchImpl);
      expect(out.response.status).toBe(502);
      expect(((await out.response.json()) as { error: string }).error).toContain("grande demais");
    }
    const fits = (async () => new Response(new Uint8Array(MAX_FORWARD_BYTES))) as typeof fetch;
    const ok = await forwardToOffice({ url: "https://escritorio.exemplo", session: "s1", anchor: null }, new Request("app://workforces/map/map.tmj"), fits);
    expect(ok.response.status).toBe(200);
    expect((await ok.response.arrayBuffer()).byteLength).toBe(MAX_FORWARD_BYTES);
  });

  it("resposta que não cabe num Response dá 502 em vez de exceção", async () => {
    for (const status of [205, 600]) {
      const { base } = await fakeOffice({ status });
      const out = await forwardToOffice({ url: base, session: "s1", anchor: null }, new Request("app://workforces/api/me"));
      expect(out.response.status, String(status)).toBe(502);
      expect(out.response.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    }
  });

  it("barra invertida não leva a fora de /api e /map", async () => {
    const called: string[] = [];
    const spy = (async (input: URL | string) => {
      called.push(String(input));
      return new Response("{}");
    }) as typeof fetch;
    const out = await forwardToOffice({ url: "https://escritorio.exemplo", session: "s1", anchor: null }, new Request("app://workforces/api\\..\\..\\x"), spy);
    expect(out.response.status).toBe(404);
    expect(called).toEqual([]);
  });

  it("redirecionamento não é seguido", async () => {
    const other = await fakeOffice();
    const { base } = await fakeOffice({ status: 302, headers: { location: `${other.base}/api/me` } });
    const out = await forwardToOffice({ url: base, session: "s1", anchor: null }, new Request("app://workforces/api/me"));
    expect(out.response.status).toBe(502);
    expect(other.seen).toHaveLength(0);
  });
});

describe("sessionFromSetCookie", () => {
  it("ignora valor que não cabe num cabeçalho", () => {
    expect(sessionFromSetCookie(["wf_session=%0A; Path=/"])).toBeNull();
    expect(sessionFromSetCookie(["wf_session=%E0%A4%A; Path=/"])).toBeNull();
    expect(sessionFromSetCookie(["wf_session=ok; Path=/"])).toEqual({ kind: "set", value: "ok" });
  });
});

describe("checkReachable", () => {
  it("diz se o escritório responde, e com que nome", async () => {
    const { base, seen } = await fakeOffice({ status: 200, body: JSON.stringify({ ok: true, name: "Loja" }) });
    expect(await checkReachable(base)).toEqual({ up: true, name: "Loja", occupancy: null });
    expect(seen[0].url).toBe("/api/health");
    expect(await checkReachable(await closedPort())).toEqual({ up: false, name: null, occupancy: null });
  });

  it("traz a lotação quando o escritório informa, e só se ela for coerente (texto de fora, #70)", async () => {
    const occupancy = { online: 2, desksTaken: 6, desksTotal: 8 };
    const good = await fakeOffice({ status: 200, body: JSON.stringify({ ok: true, name: "Loja", occupancy }) });
    expect(await checkReachable(good.base)).toEqual({ up: true, name: "Loja", occupancy });
    for (const bad of [{ online: -1, desksTaken: 6, desksTotal: 8 }, { online: 2, desksTaken: 9, desksTotal: 8 }, "cheio", null]) {
      const { base } = await fakeOffice({ status: 200, body: JSON.stringify({ ok: true, name: "Loja", occupancy: bad }) });
      expect(await checkReachable(base)).toEqual({ up: true, name: "Loja", occupancy: null });
    }
  });

  it("manda a sessão guardada, se houver, e aceita a lotação sem o número de pessoas online (#70)", async () => {
    const occupancy = { desksTaken: 6, desksTotal: 8 };
    const office = await fakeOffice({ status: 200, body: JSON.stringify({ ok: true, name: "Loja", occupancy }) });
    expect(await checkReachable(office.base)).toEqual({ up: true, name: "Loja", occupancy });
    expect(office.seen[0].headers.authorization).toBeUndefined();
    await checkReachable(office.base, undefined, "wf_sessao");
    expect(office.seen[1].headers.authorization).toBe("Bearer wf_sessao");
  });

  it("checkReachable não segue redirecionamento", async () => {
    const { base } = await fakeOffice({ status: 302, headers: { location: "http://127.0.0.1:1/" } });
    expect(await checkReachable(base)).toEqual({ up: false, name: null, occupancy: null });
  });

  it("redirecionamento para outra porta: não vai até lá, e a porta morta não conta como escritório no ar (#22)", async () => {
    const target = await fakeOffice({ status: 200, body: JSON.stringify({ ok: true, name: "Outro" }) });
    const toLive = await fakeOffice({ status: 302, headers: { location: `${target.base}/api/health` } });
    expect(await checkReachable(toLive.base)).toEqual({ up: false, name: null, occupancy: null });
    expect(target.seen).toEqual([]);
    const toDead = await fakeOffice({ status: 302, headers: { location: `${await closedPort()}/api/health` } });
    expect(await checkReachable(toDead.base)).toEqual({ up: false, name: null, occupancy: null });
  });

  it("o nome que vem do servidor é texto de fora: longo, com quebra de linha ou ausente vira null", async () => {
    for (const body of [JSON.stringify({ ok: true, name: "a".repeat(500) }), JSON.stringify({ ok: true, name: "x\ny" }), JSON.stringify({ ok: true }), "não é json"]) {
      const { base } = await fakeOffice({ status: 200, body });
      expect(await checkReachable(base)).toEqual({ up: true, name: null, occupancy: null });
    }
    const { base } = await fakeOffice({ status: 500, body: JSON.stringify({ ok: true, name: "Loja" }) });
    expect(await checkReachable(base)).toEqual({ up: false, name: null, occupancy: null });
  });
});

describe("forwardToOffice — troca de nome", () => {
  const rename = (base: string) =>
    forwardToOffice({ url: base, session: "s1", anchor: null }, new Request("app://workforces/api/me/name", { method: "PUT", headers: { "content-type": "application/json" }, body: '{"name":"Chefe"}' }));

  it("o 200 do PUT /api/me/name traz o nome novo", async () => {
    const { base } = await fakeOffice({ headers: { "content-type": "application/json" }, body: '{"id":1,"name":"Chefe","isAdmin":false}' });
    expect((await rename(base)).renamed).toBe("Chefe");
  });

  it("um 409 não troca nada, nem o 200 de outro caminho", async () => {
    const taken = await fakeOffice({ status: 409, headers: { "content-type": "application/json" }, body: '{"error":"x","code":"name-taken"}' });
    expect((await rename(taken.base)).renamed).toBeNull();
    const other = await fakeOffice({ headers: { "content-type": "application/json" }, body: '{"id":1,"name":"Chefe","isAdmin":false}' });
    const me = await forwardToOffice({ url: other.base, session: "s1", anchor: null }, new Request("app://workforces/api/me"));
    expect(me.renamed).toBeNull();
  });
});
