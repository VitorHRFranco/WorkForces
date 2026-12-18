import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface BuilderConfig {
  electronVersion?: string;
  appId?: string;
  productName?: string;
  artifactName?: string;
  npmRebuild?: boolean;
  electronLanguages?: string[];
  linux?: { target?: { target: string; arch: string[] }[]; executableName?: string; artifactName?: string };
  nsis?: { perMachine?: boolean; oneClick?: boolean; allowElevation?: boolean; allowToChangeInstallationDirectory?: boolean; license?: string; installerLanguages?: string[]; language?: string };
  protocols?: { schemes: string[] }[];
  publish?: unknown;
  extraResources?: unknown[];
}

const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;
const config = read<BuilderConfig>("../release/electron-builder.json");
const app = read<{ devDependencies: Record<string, string> }>("../package.json");

// O instalador é o que o usuário guarda: identidade, instalação por usuário e o endereço dos releases não mudam por acaso.
describe("configuração do electron-builder", () => {
  it("empacota o Electron do app, na mesma versão", () => {
    expect(config.electronVersion).toBe(app.devDependencies.electron);
  });

  it("Linux: AppImage x64 (o que o electron-updater atualiza), com o executável workforces (#16)", () => {
    expect(config.linux?.target).toEqual([{ target: "AppImage", arch: ["x64"] }]);
    expect(config.linux?.executableName).toBe("workforces");
    expect(config.linux?.artifactName).toBe("WorkForces.${ext}");
  });

  it("leva só os idiomas do Chromium que o app usa (#28)", () => {
    // en-US é também o idioma de reserva do Chromium: sem ele, um Windows em outro idioma abriria sem textos do sistema.
    expect(config.electronLanguages).toEqual(["en-US", "pt-BR"]);
  });

  // Sem a versão no nome (#53): o site aponta para releases/latest/download/<nome>, que só existe se o nome não mudar.
  it("mantém a identidade do app e o nome fixo do instalador", () => {
    expect(config.appId).toBe("io.github.vitorhrfranco.workforces");
    expect(config.productName).toBe("WorkForces");
    expect(config.artifactName).toBe("WorkForces-Setup.${ext}");
  });

  it("assistente: só para mim por padrão, para todos pedindo administrador, pasta escolhida e licença", () => {
    expect(config.nsis?.oneClick).toBe(false);
    expect(config.nsis?.perMachine).toBe(false);
    expect(config.nsis?.allowElevation).toBe(true);
    expect(config.nsis?.allowToChangeInstallationDirectory).toBe(true);
    expect(config.nsis?.license).toBe("release/stage/LICENSE.txt");
    // #39: o instalador escolhe entre inglês e português pelo idioma do Windows, sem um idioma fixo por cima.
    expect(config.nsis?.installerLanguages).toEqual(["en_US", "pt_BR"]);
    expect(config.nsis?.language).toBeUndefined();
  });

  it("não registra mais o link workforces:// (os convites saíram no #42)", () => {
    expect(config.protocols).toBeUndefined();
  });

  it("publica como rascunho nos releases do repositório", () => {
    expect(config.publish).toEqual({ provider: "github", owner: "VitorHRFranco", repo: "WorkForces", releaseType: "draft" });
  });

  it("não recompila módulos nativos e leva o runtime para resources/runtime", () => {
    expect(config.npmRebuild).toBe(false);
    expect(config.extraResources).toContainEqual(expect.objectContaining({ from: "release/stage/runtime", to: "runtime" }));
  });

  it("leva os créditos da arte para dentro do app instalado (a OGA-BY pede o crédito onde a arte é distribuída)", () => {
    expect(config.extraResources).toContainEqual(expect.objectContaining({ from: "../../assets/CREDITS.md", to: "CREDITS.md" }));
  });
});
