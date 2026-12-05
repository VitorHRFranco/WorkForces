import { createServer } from "node:net";

/** A primeira porta livre a partir de `first`, testando no máximo `tries` portas (sem passar de 65535); null se nenhuma. */
export async function pickFreePort(first: number, isFree: (port: number) => Promise<boolean>, tries = 100): Promise<number | null> {
  for (let port = first; port < first + tries && port <= 65535; port++) {
    if (await isFree(port)) return port;
  }
  return null;
}

/**
 * A porta parece livre? Abre e fecha um servidor em 127.0.0.1 na hora. Só no loopback: ouvir em todas as redes faria o Windows
 * perguntar do Firewall para o próprio app. Quem ocupa a porta só em 0.0.0.0 escapa daqui, mas o servidor não sobe nela e a
 * tela oferece "Usar outra porta".
 */
export function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen({ port, host: "127.0.0.1", exclusive: true }, () => server.close(() => resolve(true)));
  });
}
