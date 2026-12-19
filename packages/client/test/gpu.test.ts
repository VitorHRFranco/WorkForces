import { describe, expect, it, vi } from "vitest";
import { enableGpu, isSoftwareGpu, type GpuAddon, type Renderer } from "../src/terminal/gpu";

function make(load: () => void = () => {}) {
  const seen: Renderer[] = [];
  let lose = () => {};
  const dispose = vi.fn();
  const addon = {
    activate: () => {},
    dispose,
    onContextLoss: (listener: () => void) => {
      lose = listener;
      return { dispose: () => {} };
    },
  } as unknown as GpuAddon;
  const run = (available: () => boolean = () => true, create = () => addon) => enableGpu({ loadAddon: load }, (renderer) => seen.push(renderer), available, create);
  return { seen, dispose, run, lose: () => lose() };
}

describe("desenho do terminal com a GPU (#94)", () => {
  it("placa de mentira, que desenha na CPU, não conta", () => {
    for (const name of [
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
      "ANGLE (Mesa, llvmpipe (LLVM 17.0.6, 256 bits), OpenGL 4.5)",
      "ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ])
      expect(isSoftwareGpu(name), name).toBe(true);
    for (const name of [
      "ANGLE (Intel, Intel(R) Arc(TM) B580 Graphics (0x0000E20B) Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 17.0.6), OpenGL 4.6)",
    ])
      expect(isSoftwareGpu(name), name).toBe(false);
  });

  it("com placa, usa a GPU; sem placa, o desenho comum", () => {
    const t = make();
    t.run();
    expect(t.seen).toEqual(["gpu"]);
    t.run(() => false);
    expect(t.seen.at(-1)).toBe("dom");
  });

  it("se a placa cai no meio, o terminal volta ao desenho comum", () => {
    const t = make();
    t.run();
    t.lose();
    expect(t.dispose).toHaveBeenCalledOnce();
    expect(t.seen).toEqual(["gpu", "dom"]);
  });

  it("erro ao ligar não derruba o terminal", () => {
    const broken = make(() => {
      throw new Error("sem WebGL2");
    });
    broken.run();
    expect(broken.dispose).toHaveBeenCalledOnce();
    expect(broken.seen).toEqual(["dom"]);
    const query = make();
    query.run(() => {
      throw new Error("consulta falhou");
    });
    expect(query.seen).toEqual(["dom"]);
  });
});
