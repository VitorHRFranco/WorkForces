import { useEffect, useState } from "preact/hooks";
import { ScreenController, type ScreenDeps } from "./controller";

/** Leituras para os testes E2E: quadros mandados, recebidos e pintados. */
export type ScreenHook = Readonly<ScreenController["counts"]>;

export function createScreen(deps: Omit<ScreenDeps, "canvas">): ScreenController {
  const canvas = document.createElement("canvas");
  canvas.className = "screen-image";
  const controller = new ScreenController({ ...deps, canvas });
  (window as Window & { __wfScreen?: ScreenHook }).__wfScreen = controller.counts;
  return controller;
}

/** Redesenha o componente quando a tela compartilhada muda. */
export function useScreenVersion(controller: ScreenController): void {
  const [, setVersion] = useState(0);
  useEffect(() => controller.subscribe(() => setVersion((version) => version + 1)), [controller]);
}
