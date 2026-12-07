import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const AGENT = fileURLToPath(new URL("./support/fake-agent.mjs", import.meta.url));
const children: ReturnType<typeof spawn>[] = [];
afterEach(() => {
  for (const child of children.splice(0)) child.kill();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("agente de brinquedo dos E2E", () => {
  it("o Enter como \r, \n ou \r\n fecha a linha, mesmo em pedaços, sem linha vazia a mais", async () => {
    const child = spawn(process.execPath, [AGENT], { stdio: ["pipe", "pipe", "ignore"] });
    children.push(child);
    let out = "";
    child.stdout!.setEncoding("utf8");
    child.stdout!.on("data", (chunk: string) => (out += chunk));
    for (const piece of ["um\r", "dois\r", "\n", "três\r\n"]) {
      child.stdin!.write(piece);
      await sleep(50);
    }
    const echoes = () => out.split("\r\n").filter((line) => line.startsWith("recebi:"));
    for (let i = 0; i < 50 && echoes().length < 3; i++) await sleep(50);
    await sleep(100);
    expect(echoes()).toEqual(["recebi: um", "recebi: dois", "recebi: três"]);
  });
});
