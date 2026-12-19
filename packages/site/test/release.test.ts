import { describe, expect, it } from "vitest";
import { type GithubRelease, siteRelease } from "../src/release.ts";

const release = (tag: string, names: string[]): GithubRelease => ({
  tag_name: tag,
  assets: names.map((name) => ({ name, size: 1000, browser_download_url: `https://github.com/VitorHRFranco/WorkForces/releases/download/${tag}/${name}` })),
});
const FIXED = ["WorkForces-Setup.exe", "WorkForces-Setup.exe.blockmap", "WorkForces.AppImage", "WorkForces-Server-windows-x64.zip", "WorkForces-Server-linux-x64.tar.gz", "latest.yml", "latest-linux.yml"];
const V016 = ["latest-linux.yml", "latest.yml", "WorkForces-0.1.6-x86_64.AppImage", "WorkForces-Server-0.1.6-linux-x64.tar.gz", "WorkForces-Server-0.1.6-windows-x64.zip", "WorkForces-Setup-0.1.6.exe", "WorkForces-Setup-0.1.6.exe.blockmap"];

describe("os downloads do site (#53)", () => {
  it("com o nome fixo, o link é sempre o da última versão", () => {
    const { version, files } = siteRelease(release("v0.2.0", FIXED));
    expect(version).toBe("0.2.0");
    expect(files.windows).toEqual({ url: "https://github.com/VitorHRFranco/WorkForces/releases/latest/download/WorkForces-Setup.exe", size: 1000 });
    expect(files.linux?.url).toBe("https://github.com/VitorHRFranco/WorkForces/releases/latest/download/WorkForces.AppImage");
  });

  it("a 0.1.6, com a versão no nome, usa o link daquele release", () => {
    const { files } = siteRelease(release("v0.1.6", V016));
    expect(files.windows?.url).toBe("https://github.com/VitorHRFranco/WorkForces/releases/download/v0.1.6/WorkForces-Setup-0.1.6.exe");
    expect(files.linux?.url).toContain("/v0.1.6/WorkForces-0.1.6-x86_64.AppImage");
    expect(files["server-windows"]?.url).toContain("/v0.1.6/WorkForces-Server-0.1.6-windows-x64.zip");
    expect(files["server-linux"]?.url).toContain("/v0.1.6/WorkForces-Server-0.1.6-linux-x64.tar.gz");
  });

  it("o ARM64 só entra quando o release o traz", () => {
    expect(siteRelease(release("v0.2.0", FIXED)).files).not.toHaveProperty("server-linux-arm64");
    expect(siteRelease(release("v0.3.0", [...FIXED, "WorkForces-Server-linux-arm64.tar.gz"])).files["server-linux-arm64"]?.url).toContain("latest/download/WorkForces-Server-linux-arm64.tar.gz");
  });

  it("sem um pacote obrigatório, a publicação para em vez de sair com um botão quebrado", () => {
    expect(() => siteRelease(release("v0.2.0", FIXED.filter((name) => name !== "WorkForces.AppImage")))).toThrow("WorkForces.AppImage");
  });
});
