import { useEffect, useState } from "preact/hooks";
import { ScreenController, type ScreenDeps } from "./controller";
import { previewOf } from "./preview";

/** Leituras para os testes E2E: quadros mandados, recebidos e pintados. */
export type ScreenHook = Readonly<ScreenController["counts"]>;

export function createScreen(deps: Omit<ScreenDeps, "canvas" | "copy" | "preview">): ScreenController {
  const canvas = document.createElement("canvas");
  canvas.className = "screen-image";
  const video = document.createElement("video");
  video.className = "screen-image";
  video.muted = true;
  const copy = {
    element: video,
    show: (stream: MediaStream | null) => {
      video.srcObject = stream;
      // Trocada ou tirada antes de começar, o `play` falha, e não há o que fazer.
      if (stream) void video.play().catch(() => {});
    },
  };
  const controller = new ScreenController({ ...deps, canvas, copy, preview: previewOf });
  (window as Window & { __wfScreen?: ScreenHook }).__wfScreen = controller.counts;
  return controller;
}

/** Redesenha o componente quando a tela compartilhada muda. */
export function useScreenVersion(controller: ScreenController): void {
  const [, setVersion] = useState(0);
  useEffect(() => controller.subscribe(() => setVersion((version) => version + 1)), [controller]);
}
