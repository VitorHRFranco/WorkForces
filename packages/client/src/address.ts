/** A porta padrão do escritório: a que o campo Porta já traz e a que vale quando ele fica vazio. */
export const DEFAULT_PORT = "4600";

/**
 * Separa um endereço colado em IP (ou nome) e porta: tira o esquema, o caminho e os espaços. A porta é o que vem depois do
 * último ":" fora dos colchetes do IPv6; sem porta, `port` é "".
 */
export function splitAddress(text: string): { ip: string; port: string } {
  let rest = text.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  rest = rest.split(/[/?#]/, 1)[0] ?? "";
  const bracket = rest.lastIndexOf("]");
  const colon = rest.lastIndexOf(":");
  if (colon > bracket && colon !== -1) return { ip: rest.slice(0, colon), port: rest.slice(colon + 1) };
  return { ip: rest, port: "" };
}

/**
 * O endereço que o app recebe: `ip:porta`, com a 4600 quando a porta fica vazia. Uma porta digitada no próprio campo IP
 * (`10.0.0.5:4700`, enviado com Enter sem sair do campo) vale mais que a do campo Porta.
 */
export function joinAddress(ip: string, port: string): string {
  const parts = splitAddress(ip);
  return `${httpPrefix(ip)}${parts.ip}:${parts.port || port.trim() || DEFAULT_PORT}`;
}

/** O app usa https por padrão; um `http://` digitado (servidor sem criptografia no próprio computador) fica. */
function httpPrefix(text: string): string {
  return /^http:[/][/]/i.test(text.trim()) ? "http://" : "";
}

/**
 * O que o campo IP faz com o texto: digitando, fica como está (senão `10.0.0.5:` perderia o dois-pontos e a porta digitada
 * iria para o IP); colando ou saindo do campo, separa IP e porta. `port` null: a Porta não muda.
 */
export function ipFieldValue(value: string, how: "type" | "paste" | "blur"): { ip: string; port: string | null } {
  if (how === "type") return { ip: value, port: null };
  const parts = splitAddress(value);
  return { ip: `${httpPrefix(value)}${parts.ip}`, port: parts.port === "" ? null : parts.port };
}

/** Como um escritório aparece: o nome que ele informou ou, sem nome, o `host:porta`. */
export function displayName(office: { name: string | null; host: string }): string {
  return office.name ?? office.host;
}

/** O `host:porta` de uma origem (`https://192.168.0.10:4600` → `192.168.0.10:4600`). */
export function hostOf(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}
