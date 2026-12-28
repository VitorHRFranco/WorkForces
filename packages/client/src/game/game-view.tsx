import type { AgentInfo, Point } from "@workforces/protocol";
import Phaser from "phaser";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { OfficeScene, type OfficeSceneDeps, type WalkRequest } from "./office-scene";

/** Monta o jogo uma vez (as dependências são estáveis durante a vida da página). */
export function GameView({
  deps,
  keyboardEnabled,
  panelOpen,
  sceneRef,
  walkTo,
  onWalkFailed,
  onMapMenu,
}: {
  deps: OfficeSceneDeps;
  keyboardEnabled: boolean;
  panelOpen: boolean;
  sceneRef?: { current: OfficeScene | null };
  /** Ir até a pessoa (#62) ou a sala (#122): cada `nonce` novo é um pedido (clicar duas vezes no mesmo nome anda de novo). */
  walkTo?: { target: WalkRequest; nonce: number } | null;
  /** O pedido de `walkTo` não achou caminho (ou a pessoa já saiu): o personagem não anda. */
  onWalkFailed?: () => void;
  /** O botão direito num robô (#83) ou numa mesa (#164), com o ponto da página: a página decide qual menu abre. */
  onMapMenu?: (agent: AgentInfo | null, deskId: string | null, at: Point) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<OfficeScene | null>(null);

  const mapMenu = useRef(onMapMenu);
  mapMenu.current = onMapMenu;

  useEffect(() => {
    const element = host.current!;
    const officeScene = new OfficeScene(deps);
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: element,
      // A suavização por hardware pesa sem placa de vídeo, e a arte tem a dela (`setSmooth`, na cena).
      antialiasGL: false,
      backgroundColor: deps.map.backgroundColor ?? "#000000",
      scale: { mode: Phaser.Scale.RESIZE, width: element.clientWidth, height: element.clientHeight },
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
    // Arrastando o mapa (#138), o mouse continua dele por cima dos botões e fora da janela.
    const hold = (event: PointerEvent) => {
      if (event.button === 0 && event.target === game.canvas) game.canvas.setPointerCapture(event.pointerId);
    };
    element.addEventListener("pointerdown", hold);
    const onContext = (event: MouseEvent) => {
      const at = { x: event.clientX, y: event.clientY };
      const agent = officeScene.robotAt(at);
      const deskId = officeScene.deskIdAt(at);
      if (!agent && deskId === null) return;
      event.preventDefault();
      mapMenu.current?.(agent, deskId, at);
    };
    element.addEventListener("contextmenu", onContext);
    return () => {
      element.removeEventListener("contextmenu", onContext);
      element.removeEventListener("pointerdown", releaseFocus);
      element.removeEventListener("pointerdown", hold);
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
    scene.current?.walkOnRequest(walkTo.target, onWalkFailed);
  }, [walkTo?.nonce]);

  return <div class="game" ref={host} />;
}
