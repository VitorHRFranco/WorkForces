import { createServer } from "node:net";

/** A primeira porta livre a partir de `first`, testando no máximo `tries` portas (sem passar de 65535); null se nenhuma. */
export async function pickFreePort(first: number, isFree: (port: number) => Promise<boolean>, tries = 100): Promise<number | null> {
  for (let port = first; port < first + tries && port <= 65535; port++) {
    if (await isFree(port)) return port;
  }
  return null;
}

/** Dá para ouvir nesta porta em todas as redes agora? Abre e fecha um servidor na hora. */
export function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen({ port, host: "0.0.0.0", exclusive: true }, () => server.close(() => resolve(true)));
  });
}
