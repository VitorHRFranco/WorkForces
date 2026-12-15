import type { SoundPrefs } from "@workforces/protocol";
import { useEffect, useRef, useState } from "preact/hooks";
import { uiSound } from "../audio/ui-sound";
import { bridge } from "../bridge";
import { t } from "../i18n";
import { applyAnimations } from "../motion";
import { PostIt } from "../theme/postit";
import { Modal } from "./modal";
import { pauseAfterKey } from "./pause-state";

const DEFAULT_SOUNDS: SoundPrefs = { on: true, volume: 0.5 };
const FIRST_CONTROL = "input:not([disabled]), button:not([disabled])";

/**
 * Menu de pausa do escritório (#80): abre no Esc com "Continuar" e "Configurações".
 * "Configurações" troca o conteúdo do mesmo modal para os ajustes de som (#65) e avisos dos agentes (#72),
 * que valem na hora; "Voltar" ou Esc retornam aos dois itens.
 */
export function PauseMenu({
  view,
  onViewChange,
  onClose,
  onAgentAlertsChange,
}: {
  view: "main" | "settings";
  onViewChange: (next: "main" | "settings") => void;
  onClose: () => void;
  onAgentAlertsChange: (on: boolean) => void;
}) {
  const [sounds, setSounds] = useState<SoundPrefs | null>(null);
  const soundsRef = useRef<SoundPrefs>(DEFAULT_SOUNDS);
  if (sounds !== null) soundsRef.current = sounds;
  /** Último valor gravado no perfil: o que volta se a gravação falhar. */
  const savedSounds = useRef<SoundPrefs>(DEFAULT_SOUNDS);
  /** Número da última gravação de cada preferência: só a falha da mais nova volta atrás. */
  const soundsSeq = useRef(0);
  const alertsSeq = useRef(0);
  const [agentAlerts, setAgentAlerts] = useState<boolean | null>(null);
  const agentAlertsRef = useRef<boolean>(true);
  if (agentAlerts !== null) agentAlertsRef.current = agentAlerts;
  const [animations, setAnimations] = useState<boolean | null>(null);
  const animationsRef = useRef<boolean>(true);
  if (animations !== null) animationsRef.current = animations;
  const animationsSeq = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    const soundsPref = bridge?.prefs?.sounds;
    if (!soundsPref) {
      setSounds(DEFAULT_SOUNDS);
    } else {
      void soundsPref
        .get()
        .then((prefs) => {
          if (!active) return;
          soundsRef.current = prefs;
          savedSounds.current = prefs;
          setSounds(prefs);
          uiSound.setPrefs(prefs);
        })
        .catch(() => {
          if (active) setSounds(DEFAULT_SOUNDS);
        });
    }
    const animationsPref = bridge?.prefs?.animations;
    if (!animationsPref) {
      setAnimations(true);
    } else {
      void animationsPref
        .get()
        .then((on) => {
          if (!active) return;
          animationsRef.current = on;
          setAnimations(on);
        })
        .catch(() => {
          if (active) setAnimations(true);
        });
    }
    const alertsPref = bridge?.prefs?.agentAlerts;
    if (!alertsPref) {
      setAgentAlerts(true);
    } else {
      void alertsPref
        .get()
        .then((on) => {
          if (!active) return;
          agentAlertsRef.current = on;
          setAgentAlerts(on);
        })
        .catch(() => {
          if (active) setAgentAlerts(true);
        });
    }
    return () => {
      active = false;
      mounted.current = false;
    };
  }, []);

  // Foco no primeiro item ao abrir e ao trocar entre os dois itens e as configurações.
  const soundsReady = sounds !== null;
  const focusTarget = view === "main" ? "main" : soundsReady ? "settings-ready" : "settings-loading";
  useEffect(() => {
    const body = bodyRef.current;
    const active = document.activeElement;
    // Quando as preferências chegam, só leva o foco ao primeiro ajuste se ele ainda estiver no "Voltar" ou fora daqui.
    if (focusTarget === "settings-ready" && active && body?.contains(active) && !active.closest(".pause-actions")) return;
    body?.querySelector<HTMLElement>(FIRST_CONTROL)?.focus();
  }, [focusTarget]);

  /** Vale na hora (o tocador já usa); o perfil só é gravado com `save`, ao soltar o controle do volume. */
  const previewSounds = (next: SoundPrefs) => {
    soundsRef.current = next;
    setSounds(next);
    uiSound.setPrefs(next);
  };
  const updateSounds = (next: SoundPrefs) => {
    const previous = savedSounds.current;
    previewSounds(next);
    savedSounds.current = next;
    const seq = ++soundsSeq.current;
    void bridge?.prefs?.sounds?.set(next).catch(() => {
      // Uma gravação mais nova já valeu: não desfaz a dela.
      if (seq !== soundsSeq.current) return;
      savedSounds.current = previous;
      soundsRef.current = previous;
      if (mounted.current) setSounds(previous);
      uiSound.setPrefs(previous);
    });
  };

  /** Vale na hora; se a gravação falhar (e nenhuma mais nova valeu), volta ao que era. */
  const updateAnimations = (on: boolean) => {
    const previous = animationsRef.current;
    const seq = ++animationsSeq.current;
    animationsRef.current = on;
    setAnimations(on);
    applyAnimations(on);
    void bridge?.prefs?.animations?.set(on).catch(() => {
      if (seq !== animationsSeq.current) return;
      animationsRef.current = previous;
      if (mounted.current) setAnimations(previous);
      applyAnimations(previous);
    });
  };

  const updateAgentAlerts = (on: boolean) => {
    const previous = agentAlertsRef.current;
    const seq = ++alertsSeq.current;
    agentAlertsRef.current = on;
    setAgentAlerts(on);
    onAgentAlertsChange(on);
    void bridge?.prefs?.agentAlerts?.set(on).catch(() => {
      if (seq !== alertsSeq.current) return;
      agentAlertsRef.current = previous;
      if (mounted.current) setAgentAlerts(previous);
      onAgentAlertsChange(previous);
    });
  };

  const handleEscape = () => {
    const next = pauseAfterKey(view, "Escape");
    if (next === null) onClose();
    else onViewChange(next);
  };

  // Gravar ao soltar o controle: o evento "change" nativo (o preact/compat troca o onChange do input por onInput).
  const volumeRef = useRef<HTMLInputElement>(null);
  const updateSoundsRef = useRef(updateSounds);
  updateSoundsRef.current = updateSounds;
  useEffect(() => {
    const slider = volumeRef.current;
    if (!slider) return;
    const onChange = () => updateSoundsRef.current({ ...soundsRef.current, volume: Number(slider.value) / 100 });
    slider.addEventListener("change", onChange);
    return () => slider.removeEventListener("change", onChange);
  }, [view]);

  const currentSounds = sounds ?? DEFAULT_SOUNDS;
  const volumePercent = Math.round(currentSounds.volume * 100);

  return (
    <Modal title={t(view === "settings" ? "pause.settings" : "pause.title")} onClose={onClose} onEscape={handleEscape}>
      {view === "main" ? (
        <div class="pause-menu" ref={bodyRef}>
          <PostIt paper="amarelo" size="grande" class="cz-acao" label={t("pause.continue")} hint={null} onClick={onClose}>
            {t("pause.continue")}
          </PostIt>
          <PostIt paper="escuro-2" size="grande" class="cz-acao" label={t("pause.settings")} hint={null} onClick={() => onViewChange("settings")}>
            {t("pause.settings")}
          </PostIt>
        </div>
      ) : (
        <div class="pause-settings" ref={bodyRef}>
          <div class="cz-prefs">
            <h3 class="cz-titulo">{t("prefs.sounds")}</h3>
            <label class="cz-pref">
              <input
                type="checkbox"
                checked={currentSounds.on}
                disabled={sounds === null}
                onChange={(event) => updateSounds({ ...currentSounds, on: event.currentTarget.checked })}
              />
              <span>{t("prefs.soundsOn")}</span>
            </label>
            <label class="cz-pref pause-volume">
              <span>{t("prefs.volume")}</span>
              <input
                type="range"
                ref={volumeRef}
                min={0}
                max={100}
                step={1}
                value={volumePercent}
                aria-label={t("prefs.volume")}
                aria-valuetext={`${volumePercent}%`}
                disabled={sounds === null}
                onInput={(event) => previewSounds({ ...currentSounds, volume: Number(event.currentTarget.value) / 100 })}
              />
              <span aria-hidden="true">{volumePercent}%</span>
            </label>
            <label class="cz-pref">
              <input
                type="checkbox"
                aria-describedby="pause-animations-hint"
                checked={animations ?? true}
                disabled={animations === null}
                onChange={(event) => updateAnimations(event.currentTarget.checked)}
              />
              <span>{t("prefs.animations")}</span>
            </label>
            <small id="pause-animations-hint" class="campo-regra">
              {t("prefs.animationsHint")}
            </small>
            <label class="cz-pref">
              <input
                type="checkbox"
                aria-describedby="pause-alerts-hint"
                checked={agentAlerts ?? true}
                disabled={agentAlerts === null}
                onChange={(event) => updateAgentAlerts(event.currentTarget.checked)}
              />
              <span>{t("prefs.agentAlerts")}</span>
            </label>
            <small id="pause-alerts-hint" class="campo-regra">
              {t("prefs.agentAlertsHint")}
            </small>
          </div>
          <div class="customize-actions pause-actions">
            <PostIt paper="escuro-2" size="grande" class="cz-acao" label={t("pause.back")} hint={null} onClick={() => onViewChange("main")}>
              {t("pause.back")}
            </PostIt>
          </div>
        </div>
      )}
    </Modal>
  );
}
