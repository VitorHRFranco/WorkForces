import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { archiveName, nodeDownload, startScript } from "../release/stage-server.js";

describe("montagem do WorkForces Server (#45)", () => {
  it("o nome do pacote de cada sistema, sempre o mesmo (o site aponta para ele, #53)", () => {
    expect(archiveName("linux-x64")).toBe("WorkForces-Server-linux-x64.tar.gz");
    expect(archiveName("linux-arm64")).toBe("WorkForces-Server-linux-arm64.tar.gz");
    expect(archiveName("win32-x64")).toBe("WorkForces-Server-windows-x64.zip");
  });

  it("de onde vem o Node de cada sistema, e qual hash do node.json confere", () => {
    const node = { version: "24.22.3", sha256: "win", linuxX64Sha256: "linux", linuxArm64Sha256: "arm" };
    expect(nodeDownload(node, "linux-x64")).toEqual({ url: "https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-x64.tar.xz", sha256: "linux" });
    expect(nodeDownload(node, "linux-arm64")).toEqual({ url: "https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-arm64.tar.xz", sha256: "arm" });
    expect(nodeDownload(node, "win32-x64")).toEqual({ url: "https://nodejs.org/dist/v24.22.3/win-x64/node.exe", sha256: "win" });
  });

  it("o node.json traz o hash dos três arquivos, cada um diferente (#52)", () => {
    const pin = JSON.parse(readFileSync(new URL("../release/node.json", import.meta.url), "utf8")) as Record<string, string>;
    const hashes = [pin.sha256, pin.linuxX64Sha256, pin.linuxArm64Sha256];
    for (const hash of hashes) expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(hashes).size).toBe(3);
  });

  it("os scripts de início entram na pasta do servidor e rodam o Node que vem junto", () => {
    expect(startScript("win32-x64")).toEqual({ file: "start.cmd", text: '@echo off\r\ncd /d "%~dp0"\r\nnode\\node.exe server\\dedicated.js\r\nif errorlevel 1 pause\r\n' });
    expect(startScript("linux-x64")).toEqual({ file: "start.sh", text: '#!/bin/sh\ncd "$(dirname "$0")"\nexec ./node/node server/dedicated.js\n' });
    expect(startScript("linux-arm64")).toEqual(startScript("linux-x64"));
  });
});
