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

/** O endereço que o app recebe: `ip:porta`, com a 4600 quando a porta fica vazia. */
export function joinAddress(ip: string, port: string): string {
  return `${ip.trim()}:${port.trim() || DEFAULT_PORT}`;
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
