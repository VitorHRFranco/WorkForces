import Phaser from "phaser";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { OfficeScene, type OfficeSceneDeps } from "./office-scene";

/** Monta o jogo uma vez (as dependências são estáveis durante a vida da página). */
export function GameView({
  deps,
  keyboardEnabled,
  panelOpen,
  sceneRef,
  walkTo,
  onWalkFailed,
}: {
  deps: OfficeSceneDeps;
  keyboardEnabled: boolean;
  panelOpen: boolean;
  sceneRef?: { current: OfficeScene | null };
  /** Ir até a pessoa (#62): cada `nonce` novo é um pedido (clicar duas vezes no mesmo nome anda de novo). */
  walkTo?: { personId: number; nonce: number } | null;
  /** O pedido de `walkTo` não achou caminho (ou a pessoa já saiu): o personagem não anda. */
  onWalkFailed?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<OfficeScene | null>(null);

  useEffect(() => {
    const element = host.current!;
    const officeScene = new OfficeScene(deps);
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: element,
      pixelArt: true,
      backgroundColor: deps.map.backgroundColor ?? "#000000",
      scale: { mode: Phaser.Scale.RESIZE, width: element.clientWidth, height: element.clientHeight },
      physics: { default: "arcade", arcade: { gravity: { x: 0, y: 0 } } },
      scene: [officeScene],
    });
    scene.current = officeScene;
    if (sceneRef) sceneRef.current = officeScene;
    // Clicar no mapa devolve o teclado ao jogo (o Phaser faz preventDefault no mousedown do canvas).
    const releaseFocus = () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) active.blur();
    };
    element.addEventListener("pointerdown", releaseFocus);
    return () => {
      element.removeEventListener("pointerdown", releaseFocus);
      scene.current = null;
      if (sceneRef) sceneRef.current = null;
      game.destroy(true);
    };
  }, []);

  // Logo depois do desenho, e não no quadro seguinte: a primeira seta depois do Esc no chat não se perde (#19).
  useLayoutEffect(() => scene.current?.setKeyboardEnabled(keyboardEnabled), [keyboardEnabled]);
  useEffect(() => scene.current?.setPanelOpen(panelOpen), [panelOpen]);
  useEffect(() => {
    if (!walkTo) return;
    if (!(scene.current?.walkToPerson(walkTo.personId) ?? false)) onWalkFailed?.();
  }, [walkTo?.nonce]);

  return <div class="game" ref={host} />;
}
