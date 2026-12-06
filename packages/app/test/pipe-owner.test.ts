import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { pipeOwner } from "../src/win/pipe-owner.js";

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
});

// O koffi e os named pipes só existem no Windows; o CI de Linux pula (lá a pasta 0700 garante o dono).
describe.runIf(process.platform === "win32")("pipeOwner (#18)", () => {
  it("um pipe servido por este processo é deste usuário", async () => {
    const path = `\\\\.\\pipe\\workforces-teste-dono-${process.pid}-${Date.now()}`;
    const server = createServer((socket) => socket.destroy());
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(path, resolve));
    expect(await pipeOwner(path)).toBe("mine");
  });

  it("um pipe que não existe é missing", async () => {
    expect(await pipeOwner(`\\\\.\\pipe\\workforces-teste-sem-pipe-${process.pid}-${Date.now()}`)).toBe("missing");
  });
});
