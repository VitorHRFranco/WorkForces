import { useEffect, useRef } from "preact/hooks";
import { isTypingTarget } from "../game/typing";
import type { VoiceController } from "./controller";

/**
 * A tecla de falar (#89): transmite enquanto apertada. `enabled` é false com um campo, um terminal ou um modal na frente;
 * perder isso, ou o foco da janela, encerra a fala: sem o `keyup`, o microfone ficaria preso aberto.
 */
export function usePushToTalk(voice: VoiceController, enabled: boolean): void {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  useEffect(() => {
    if (!enabled) voice.release();
  }, [voice, enabled]);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code !== voice.prefs.pttKey || voice.prefs.mode !== "ptt" || !enabledRef.current || isTypingTarget(event.target as HTMLElement | null)) return;
      // Ctrl+V é colar, e não falar; a própria tecla pode ser o Ctrl da direita.
      if ((event.ctrlKey || event.altKey || event.metaKey) && !event.code.startsWith("Control")) return;
      // Andando pelos botões com o Tab, o Espaço é do botão em foco.
      if (event.code === "Space" && event.target instanceof Element && event.target.matches("button:focus-visible, a:focus-visible")) return;
      // O Espaço rolaria a página ou apertaria o botão em foco.
      event.preventDefault();
      if (!event.repeat) voice.press();
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === voice.prefs.pttKey) voice.release();
    };
    const release = () => voice.release();
    document.addEventListener("keydown", down);
    document.addEventListener("keyup", up);
    addEventListener("blur", release);
    return () => {
      document.removeEventListener("keydown", down);
      document.removeEventListener("keyup", up);
      removeEventListener("blur", release);
    };
  }, [voice]);
}
