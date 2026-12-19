import { WebglAddon } from "@xterm/addon-webgl";
import type { Terminal } from "@xterm/xterm";

export type Renderer = "gpu" | "dom";

/** Placas de mentira, que desenham na CPU: perdem para o desenho comum do xterm (DOM). */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

export function isSoftwareGpu(renderer: string): boolean {
  return SOFTWARE.test(renderer);
}

/** O nome da placa de vídeo pelo WebGL2, ou null sem ele. O contexto da consulta é solto na hora: o Chromium só mantém 16. */
function gpuName(): string | null {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return null;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return name;
}

let usable: boolean | null = null;

/** Há uma placa de verdade? A resposta vale até ela cair: depois de quedas seguidas, o Chromium pode passar a desenhar na CPU. */
function hasGpu(): boolean {
  if (usable === null) {
    const name = gpuName();
    usable = name !== null && !isSoftwareGpu(name);
  }
  return usable;
}

/** A parte do terminal que a escolha do desenho usa (nos testes, uma de mentira). */
export type GpuTerminal = Pick<Terminal, "loadAddon">;
export type GpuAddon = Pick<WebglAddon, "activate" | "dispose" | "onContextLoss">;

/**
 * Desenha o terminal, já aberto na página, com a GPU (#94). Sem placa, ou se algo falhar (agora ou depois: o driver
 * reiniciou, o notebook voltou da suspensão), o xterm segue no desenho comum; na queda, o complemento
 * espera 3 s a placa voltar antes de avisar. `onChange` diz qual ficou valendo.
 */
export function enableGpu(
  term: GpuTerminal,
  onChange: (renderer: Renderer) => void,
  available: () => boolean = hasGpu,
  create: () => GpuAddon = () => new WebglAddon(),
): void {
  let addon: GpuAddon | null = null;
  try {
    if (!available()) return onChange("dom");
    addon = create();
    const active = addon;
    active.onContextLoss(() => {
      usable = null;
      active.dispose();
      onChange("dom");
    });
    term.loadAddon(active);
    onChange("gpu");
  } catch {
    addon?.dispose();
    onChange("dom");
  }
}

/** Solta os contextos de GPU do terminal antes de ele sair da página: acumulados, o Chromium derrubaria o mais antigo, que é o do mapa. */
export function releaseGpu(element: HTMLElement): void {
  for (const canvas of Array.from(element.querySelectorAll("canvas"))) {
    canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
