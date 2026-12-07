import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer as createHttpsServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer, type ClientOptions } from "ws";
import { cachedAgentCount, fetchAnchor, officeFetch, pinOfCertificate, socketTls, trustOnFirstUse } from "../src/net/pinned.js";

const fixture = (name: string): string => readFileSync(fileURLToPath(new URL(`./fixtures/tls/${name}`, import.meta.url)), "utf8");
const [A, B] = [fixture("a.crt"), fixture("b.crt")];
const [KEY_A, KEY_B] = [fixture("a.key"), fixture("b.key")];

const servers: Server[] = [];
const sockets: WebSocketServer[] = [];

/** Escritório de mentira com o certificado A (só em 127.0.0.1). */
async function office(anchorBody: string = JSON.stringify({ anchor: A })): Promise<{ url: string; server: Server }> {
  const server = createHttpsServer({ key: KEY_A, cert: A }, (req, res) => {
    if (req.url === "/api/tls/anchor") res.writeHead(200, { "content-type": "application/json" }).end(anchorBody);
    else if (req.url === "/api/health") res.writeHead(200).end("ok");
    else res.writeHead(404).end();
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `https://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}

/** Escritório de mentira com o certificado B. */
async function bOffice(): Promise<string> {
  const server = createHttpsServer({ key: KEY_B, cert: B }, (_req, res) => res.writeHead(200).end("ok"));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  for (const wss of sockets.splice(0)) {
    for (const c of wss.clients) c.terminate();
    wss.close();
  }
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => { s.closeAllConnections(); s.close(() => resolve()); })));
});

describe("fetchAnchor", () => {
  it("com o pino certo devolve a âncora", async () => {
    const { url } = await office();
    const result = await fetchAnchor(url, pinOfCertificate(A));
    expect(result).toEqual({ ok: true, anchor: new X509Certificate(A).toString() });
    expect(pinOfCertificate((result as { anchor: string }).anchor)).toBe(pinOfCertificate(A));
  });

  it("resposta acima de 64 KiB não é lida: unreachable (#22)", async () => {
    const { url } = await office(JSON.stringify({ anchor: A, sobra: "x".repeat(70 * 1024) }));
    expect(await fetchAnchor(url, pinOfCertificate(A))).toEqual({ ok: false, error: "unreachable" });
  });

  it("redirecionamento não é seguido: unreachable (#22)", async () => {
    const target = await office();
    const server = createHttpsServer({ key: KEY_A, cert: A }, (_req, res) => res.writeHead(302, { location: `${target.url}/api/tls/anchor` }).end());
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
    expect(await fetchAnchor(url, pinOfCertificate(A))).toEqual({ ok: false, error: "unreachable" });
  });

  it("com outro pino dá mismatch", async () => {
    const { url } = await office();
    expect(await fetchAnchor(url, pinOfCertificate(B))).toEqual({ ok: false, error: "mismatch" });
  });

  it("porta fechada, resposta que não é JSON e PEM ilegível dão unreachable", async () => {
    const { url, server } = await office("isto não é json");
    expect(await fetchAnchor(url, pinOfCertificate(A))).toEqual({ ok: false, error: "unreachable" });
    const bad = await office(JSON.stringify({ anchor: "-----BEGIN CERTIFICATE-----\nlixo\n-----END CERTIFICATE-----\n" }));
    expect(await fetchAnchor(bad.url, pinOfCertificate(A))).toEqual({ ok: false, error: "unreachable" });
    await new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });
    expect(await fetchAnchor(url, pinOfCertificate(A), 1_000)).toEqual({ ok: false, error: "unreachable" });
  });
});

describe("officeFetch", () => {
  it("com a âncora certa responde, mesmo pedido por 127.0.0.1 (o nome do certificado é outro)", async () => {
    const { url } = await office();
    expect((await officeFetch(A)(`${url}/api/health`)).status).toBe(200);
  });

  it("com a âncora de outro certificado, ou sem âncora, lança erro de certificado", async () => {
    const { url } = await office();
    for (const anchor of [B, null]) {
      const error = await officeFetch(anchor)(`${url}/api/health`).then(() => null, (e: { cause?: { code?: string } }) => e);
      expect(error, String(anchor)).not.toBeNull();
      expect(error?.cause?.code, String(anchor)).toMatch(/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/);
    }
  });
});

describe("socketTls", () => {
  async function wssOffice(): Promise<string> {
    const { url, server } = await office();
    sockets.push(new WebSocketServer({ server }));
    return url.replace("https", "wss");
  }
  const connects = (url: string, anchor: string): Promise<boolean> =>
    new Promise((resolve) => {
      const ws = new WebSocket(url, socketTls(anchor) as ClientOptions);
      ws.on("open", () => { ws.terminate(); resolve(true); });
      ws.on("error", () => resolve(false));
    });

  it("com a âncora certa conecta; com a de outro certificado, não", async () => {
    const url = await wssOffice();
    expect(await connects(url, A)).toBe(true);
    expect(await connects(url, B)).toBe(false);
  });

  it("sem âncora não muda as opções", () => {
    expect(socketTls(null)).toEqual({});
  });
});

describe("fetchAnchor com âncora adulterada", () => {
  it("certificados extras no PEM não viram confiança: recusa", async () => {
    const { url } = await office(JSON.stringify({ anchor: A + B }));
    expect(await fetchAnchor(url, pinOfCertificate(A))).toEqual({ ok: false, error: "mismatch" });
    // Na primeira conexão, a tela diz que veio mais de um certificado, e não que o escritório não respondeu (#17).
    expect(await trustOnFirstUse(url)).toEqual({ ok: false, error: "bad-anchor" });
  });

  it("PEM com \r\n e linha em branco no fim: a âncora guardada é a forma normalizada (#22)", async () => {
    const crlf = String.fromCharCode(13, 10);
    const { url } = await office(JSON.stringify({ anchor: `${A.split(String.fromCharCode(10)).join(crlf)}${crlf}${crlf}` }));
    expect(await fetchAnchor(url, pinOfCertificate(A))).toEqual({ ok: true, anchor: new X509Certificate(A).toString() });
  });

  it("texto em volta do certificado é descartado: guarda só o certificado conferido", async () => {
    const { url } = await office(JSON.stringify({ anchor: `${"x".repeat(21_000)}\n${A}` }));
    const result = await fetchAnchor(url, pinOfCertificate(A));
    expect(result.ok).toBe(true);
    const anchor = (result as { anchor: string }).anchor;
    expect(anchor.match(/-----BEGIN /g)).toHaveLength(1);
    expect(anchor.length).toBeLessThan(2_000);
    expect(pinOfCertificate(anchor)).toBe(pinOfCertificate(A));
    // E a âncora guardada não confia em um servidor com outro certificado.
    const bUrl = await bOffice();
    await expect(officeFetch(anchor)(`${bUrl}/api/health`)).rejects.toThrow();
  });
});

describe("trustOnFirstUse (#42)", () => {
  it("certificado próprio: confia na primeira conexão e devolve o pino e a âncora dele", async () => {
    const { url } = await office();
    const result = await trustOnFirstUse(url);
    expect(result).toEqual({ ok: true, pin: pinOfCertificate(A), anchor: new X509Certificate(A).toString() });
  });

  it("a âncora entregue não é o certificado que o TLS apresenta: recusa", async () => {
    const { url } = await office(JSON.stringify({ anchor: B }));
    const before = cachedAgentCount();
    expect(await trustOnFirstUse(url)).toEqual({ ok: false, error: "unreachable" });
    // A tentativa que falhou não deixa o agente da âncora recusada guardado (#46).
    expect(cachedAgentCount()).toBe(before);
  });

  it("http (só localhost) não tem certificado: pino e âncora nulos", async () => {
    expect(await trustOnFirstUse("http://localhost:1")).toEqual({ ok: true, pin: null, anchor: null });
  });

  it("fora do ar: unreachable", async () => {
    expect(await trustOnFirstUse("https://127.0.0.1:1")).toEqual({ ok: false, error: "unreachable" });
  });
});

describe("cache de agentes por âncora (#22)", () => {
  it("guarda no máximo 8; o despejado termina o pedido em andamento", async () => {
    let release: () => void = () => {};
    let requested = false;
    const server = createHttpsServer({ key: KEY_A, cert: A }, (_req, res) => {
      requested = true;
      release = () => res.writeHead(200).end("ok");
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `https://127.0.0.1:${(server.address() as AddressInfo).port}/api/health`;
    // Âncoras distintas como texto (a chave do cache), todas o certificado A.
    const anchors = Array.from({ length: 9 }, (_, i) => A + String.fromCharCode(10).repeat(i + 1));
    const pending = officeFetch(anchors[0]!)(url);
    // O pedido chegou ao servidor e está esperando a resposta quando o agente dele é despejado.
    await vi.waitFor(() => expect(requested).toBe(true));
    for (const anchor of anchors.slice(1)) officeFetch(anchor);
    expect(cachedAgentCount()).toBeLessThanOrEqual(8);
    release();
    expect((await pending).status).toBe(200);
  });
});

