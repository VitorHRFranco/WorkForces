import { describe, expect, it } from "vitest";
import { archiveName, nodeDownload, startScript } from "../release/stage-server.js";

describe("montagem do WorkForces Server (#45)", () => {
  it("o nome do pacote de cada sistema, sempre o mesmo (o site aponta para ele, #53)", () => {
    expect(archiveName("linux-x64")).toBe("WorkForces-Server-linux-x64.tar.gz");
    expect(archiveName("win32-x64")).toBe("WorkForces-Server-windows-x64.zip");
  });

  it("de onde vem o Node de cada sistema, e qual hash do node.json confere", () => {
    const node = { version: "24.22.3", sha256: "win", linuxX64Sha256: "linux" };
    expect(nodeDownload(node, "linux-x64")).toEqual({ url: "https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-x64.tar.xz", sha256: "linux" });
    expect(nodeDownload(node, "win32-x64")).toEqual({ url: "https://nodejs.org/dist/v24.22.3/win-x64/node.exe", sha256: "win" });
  });

  it("os scripts de início entram na pasta do servidor e rodam o Node que vem junto", () => {
    expect(startScript("win32-x64")).toEqual({ file: "start.cmd", text: '@echo off\r\ncd /d "%~dp0"\r\nnode\\node.exe server\\dedicated.js\r\nif errorlevel 1 pause\r\n' });
    expect(startScript("linux-x64")).toEqual({ file: "start.sh", text: '#!/bin/sh\ncd "$(dirname "$0")"\nexec ./node/node server/dedicated.js\n' });
  });
});
