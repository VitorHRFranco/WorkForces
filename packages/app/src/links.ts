import { tr } from "./i18n.js";

const BAD_ADDRESS = (): string => tr("app.links.badAddress");
const ADDRESS_WITHOUT_HTTPS = (): string => tr("app.links.addressWithoutHttps");

/** http:// só vale para a própria máquina. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

type Origin = { origin: string } | { problem: "invalid" | "insecure" };

/** Origem de um endereço de servidor: http(s), sem usuário e senha, e http só em localhost. */
function originOf(text: string): Origin {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { problem: "invalid" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { problem: "invalid" };
  if (url.username !== "" || url.password !== "") return { problem: "invalid" };
  if (url.protocol === "http:" && !LOCAL_HOSTS.has(url.hostname)) return { problem: "insecure" };
  return { origin: url.origin };
}

/** Endereço digitado em "Já tenho conta": `https://host[:porta]` ou só `host[:porta]` (vira https). */
export function parseOfficeAddress(text: string): { url: string } | { error: string } {
  const input = text.trim();
  // O esquema é decidido pelo texto: `localhost:4600` não pode virar o esquema `localhost:`.
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`;
  const origin = originOf(withScheme);
  if ("problem" in origin) return { error: origin.problem === "insecure" ? ADDRESS_WITHOUT_HTTPS() : BAD_ADDRESS() };
  return { url: origin.origin };
}
