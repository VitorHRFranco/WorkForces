import type { GhState, SoundPrefs } from "@workforces/protocol";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Music } from "../audio/music";
import { uiSound } from "../audio/ui-sound";
import { bridge } from "../bridge";
import { t } from "../i18n";
import { applyAnimations } from "../motion";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { Modal } from "./modal";
import type { Voice } from "../voice";
import { pauseAfterKey, type PauseView, type SettingsTab } from "./pause-state";
import { SettingsTabs } from "./settings-tabs";
import { MusicSettings } from "./music-settings";
import { VoiceSettings, VoiceVolume } from "./voice-settings";

const DEFAULT_SOUNDS: SoundPrefs = { on: true, volume: 0.5 };
/** Por que o `gh` não serve (#120), e a página que resolve. */
const GH_HELP = {
  missing: { text: "prefs.noGh", url: "https://cli.github.com/" },
  noLogin: { text: "prefs.ghNoLogin", url: "https://cli.github.com/manual/gh_auth_login" },
} as const;
const FIRST_CONTROL = "input:not([disabled]), button:not([disabled])";

/**
 * Menu de pausa do escritório (#80, #82): abre no Esc com "Continuar", "Configurações" e "Sair do escritório", três post-its
 * sobre o mapa. "Configurações" troca o conteúdo do mesmo modal por uma folha de papel com três abas: Geral (avisos dos agentes,
 * #72, o perfil do Discord, #161, e o acesso dos computadores), Gráficos (animações, #81, e a aceleração por GPU, #94) e Sons (#65),
 * com a conversa por voz (#89). Tudo vale na hora, menos a GPU, que vale na próxima abertura; "Voltar" ou Esc retornam aos itens.
 */
export function PauseMenu({
  view,
  onViewChange,
  onClose,
  onAgentAlertsChange,
  onSharePrsChange,
  computers,
  onComputers,
  onLeave,
  voice,
  music,
}: {
  view: Exclude<PauseView, null>;
  onViewChange: (next: Exclude<PauseView, null>) => void;
  onClose: () => void;
  onAgentAlertsChange: (on: boolean) => void;
  /** Mostrar os PRs aos colegas (#120); ausente num escritório que ainda não os recebe. */
  onSharePrsChange?: (on: boolean) => void;
  /** A conta tem acesso em mais de um computador: só aí vale mostrar a lista para cortar um (#82). */
  computers: boolean;
  onComputers: () => void;
  onLeave: () => void;
  /** A conversa por voz (#89); ausente num escritório que não a tem. */
  voice?: Voice;
  /** A música do lounge (#125); ausente num escritório que não a tem. */
  music?: Music;
}) {
  /**
   * O foco já entra no primeiro item (o Enter vale na hora), mas ele só sai do lugar quando a pessoa anda com o teclado:
   * logo depois do Esc ele parecia uma opção selecionada.
   */
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // No menu principal, só de botões, o Tab não anda (#117).
      if ((event.key === "Tab" && view === "settings") || event.key.startsWith("Arrow")) setKeyboard(true);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [view]);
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
  /** null: ainda lendo do app. */
  const [sharePrs, setSharePrs] = useState<boolean | null>(null);
  /** O `gh`, de onde vêm os PRs (#120). null: ainda perguntando ao app. */
  const [gh, setGh] = useState<GhState | null>(null);
  const ghHelp = gh === null || gh === "ready" ? null : GH_HELP[gh];
  /** O perfil do Discord (#161). null: ainda lendo do app. */
  const [discord, setDiscord] = useState<boolean | null>(null);
  const [animations, setAnimations] = useState<boolean | null>(null);
  const animationsRef = useRef<boolean>(true);
  if (animations !== null) animationsRef.current = animations;
  const animationsSeq = useRef(0);
  const [gpu, setGpu] = useState<boolean | null>(null);
  const gpuSeq = useRef(0);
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
    const gpuPref = bridge?.prefs?.gpu;
    if (!gpuPref) {
      setGpu(true);
    } else {
      void gpuPref
        .get()
        .then((on) => {
          if (active) setGpu(on);
        })
        .catch(() => {
          if (active) setGpu(true);
        });
    }
    void bridge?.prefs?.sharePrs?.get().then(
      (on) => active && setSharePrs(on),
      () => {},
    );
    void bridge?.prefs?.discord?.get().then(
      (on) => active && setDiscord(on),
      () => {},
    );
    void bridge?.agents?.ghState().then(
      (found) => active && setGh(found),
      () => active && setGh("ready"),
    );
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

  /** Entra sempre em Geral, a primeira (é nela que fica o "Ver" de Computadores). */
  const [tab, setTab] = useState<SettingsTab>("general");
  useEffect(() => {
    if (view === "main") setTab("general");
  }, [view]);

  /** Montado já nas Configurações: a pessoa voltou de Computadores, e o foco volta ao "Ver" de onde saiu. */
  const fromComputers = useRef(view === "settings");
  const lastView = useRef(view);
  // Foco no primeiro item ao abrir e ao entrar nas configurações; ao voltar, no item de onde a pessoa saiu.
  useEffect(() => {
    const back = view === "main" && lastView.current === "settings" ? ".pause-item.is-ajustes" : null;
    lastView.current = view;
    const returnTo = fromComputers.current ? ".pause-computadores" : back;
    fromComputers.current = false;
    if (returnTo !== null) {
      bodyRef.current?.querySelector<HTMLElement>(returnTo)?.focus();
      return;
    }
    bodyRef.current?.querySelector<HTMLElement>(FIRST_CONTROL)?.focus();
  }, [view]);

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

  /** Só grava: o app lê a escolha ao abrir. */
  const updateGpu = (on: boolean) => {
    const seq = ++gpuSeq.current;
    setGpu(on);
    void bridge?.prefs?.gpu?.set(on).catch(() => {
      if (seq === gpuSeq.current && mounted.current) setGpu(!on);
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

  const updateSharePrs = (on: boolean) => {
    setSharePrs(on);
    // Só mostra aos colegas o que ficou gravado; esconder vale na hora.
    if (!on) onSharePrsChange?.(false);
    void bridge.prefs.sharePrs.set(on).then(
      () => onSharePrsChange?.(on),
      () => mounted.current && setSharePrs(!on),
    );
  };

  const updateDiscord = (on: boolean) => {
    setDiscord(on);
    void bridge.prefs.discord.set(on).catch(() => mounted.current && setDiscord(!on));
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
  }, [view, tab]);

  const currentSounds = sounds ?? DEFAULT_SOUNDS;
  const volumePercent = Math.round(currentSounds.volume * 100);

  const settings = view !== "main";
  return (
    <Modal
      title={t(settings ? "pause.settings" : "pause.title")}
      look={settings ? "ficha" : "pausa"}
      quietFocus={!keyboard}
      onBack={settings ? () => onViewChange("main") : undefined}
      onClose={onClose}
      onEscape={handleEscape}
    >
      {!settings ? (
        <div class="pause-menu" ref={bodyRef}>
          <PostIt paper="amarelo" size="pequeno" class="pause-item" label={t("pause.continue")} hint={null} onClick={onClose}>
            <Icon name="play" size={20} />
            <span>{t("pause.continue")}</span>
          </PostIt>
          <PostIt paper="azul" size="pequeno" class="pause-item is-ajustes" label={t("pause.settings")} hint={null} onClick={() => onViewChange("settings")}>
            <Icon name="ajustes" size={20} />
            <span>{t("pause.settings")}</span>
          </PostIt>
          <PostIt paper="vermelho" size="pequeno" class="pause-item" label={t("office.leave")} hint={null} onClick={onLeave}>
            <Icon name="sair" size={20} />
            <span>{t("office.leave")}</span>
          </PostIt>
        </div>
      ) : (
        <div class="pause-settings" ref={bodyRef}>
          <SettingsTabs tab={tab} onTab={setTab}>
            {tab === "general" && (
              <>
                <div class="pause-group">
                  <label class="pause-row">
                    <span>{t("prefs.agentAlerts")}</span>
                    <input
                      type="checkbox"
                      class="wf-chave"
                      aria-describedby="pause-alerts-hint"
                      checked={agentAlerts ?? true}
                      disabled={agentAlerts === null}
                      onChange={(event) => updateAgentAlerts(event.currentTarget.checked)}
                    />
                  </label>
                  <small id="pause-alerts-hint">{t("prefs.agentAlertsHint")}</small>
                </div>
                {onSharePrsChange && (
                  <div class="pause-group">
                    <div class={ghHelp ? "pause-row is-sem-gh" : "pause-row"}>
                      <label for="pause-prs">{t("prefs.sharePrs")}</label>
                      {ghHelp && (
                        <PostIt paper="amarelo" size="pequeno" class="pause-gh" label={t(ghHelp.text)} hint={null} onClick={() => window.open(ghHelp.url)}>
                          ?<span class="pause-gh-balao">{t(ghHelp.text)}</span>
                        </PostIt>
                      )}
                      <input
                        id="pause-prs"
                        type="checkbox"
                        class="wf-chave"
                        aria-describedby="pause-prs-hint"
                        checked={sharePrs ?? false}
                        disabled={sharePrs === null || gh !== "ready"}
                        onChange={(event) => updateSharePrs(event.currentTarget.checked)}
                      />
                    </div>
                    <small id="pause-prs-hint">{t("prefs.sharePrsHint")}</small>
                  </div>
                )}
                <div class="pause-group">
                  <label class="pause-row">
                    <span>{t("prefs.discord")}</span>
                    <input
                      type="checkbox"
                      class="wf-chave"
                      aria-describedby="pause-discord-hint"
                      checked={discord ?? false}
                      disabled={discord === null}
                      onChange={(event) => updateDiscord(event.currentTarget.checked)}
                    />
                  </label>
                  <small id="pause-discord-hint">{t("prefs.discordHint")}</small>
                </div>
                {computers && (
                  <div class="pause-row">
                    <span>{t("office.computers")}</span>
                    <PostIt paper="azul" size="pequeno" class="pause-ver pause-computadores" label={t("prefs.computersView")} hint={null} onClick={onComputers}>
                      {t("prefs.computersOpen")}
                    </PostIt>
                  </div>
                )}
              </>
            )}
            {tab === "graphics" && (
              <>
                <label class="pause-row">
                  <span>{t("prefs.animations")}</span>
                  <input
                    type="checkbox"
                    class="wf-chave"
                    checked={animations ?? true}
                    disabled={animations === null}
                    onChange={(event) => updateAnimations(event.currentTarget.checked)}
                  />
                </label>
                <div class="pause-group">
                  <label class="pause-row">
                    <span>{t("prefs.gpu")}</span>
                    <input
                      type="checkbox"
                      class="wf-chave"
                      aria-describedby="pause-gpu-hint"
                      checked={gpu ?? true}
                      disabled={gpu === null}
                      onChange={(event) => updateGpu(event.currentTarget.checked)}
                    />
                  </label>
                  <small id="pause-gpu-hint">{t("prefs.gpuHint")}</small>
                </div>
              </>
            )}
            {tab === "sounds" && (
              <>
                <h3 class="pause-section">{t("prefs.volumes")}</h3>
                <label class="pause-row">
                  <span>{t("prefs.soundsOn")}</span>
                  <input
                    type="checkbox"
                    class="wf-chave"
                    checked={currentSounds.on}
                    disabled={sounds === null}
                    onChange={(event) => updateSounds({ ...currentSounds, on: event.currentTarget.checked })}
                  />
                </label>
                <label class={currentSounds.on ? "pause-row" : "pause-row is-mudo"}>
                  <span>{t("prefs.volume")}</span>
                  <span class="pause-percent" aria-hidden="true">
                    {volumePercent}%
                  </span>
                  <input
                    type="range"
                    class="wf-volume"
                    ref={volumeRef}
                    min={0}
                    max={100}
                    step={1}
                    value={volumePercent}
                    style={{ "--nivel": `${volumePercent}%` }}
                    aria-label={t("prefs.volume")}
                    aria-valuetext={`${volumePercent}%`}
                    disabled={sounds === null}
                    onInput={(event) => previewSounds({ ...currentSounds, volume: Number(event.currentTarget.value) / 100 })}
                  />
                </label>
                {voice && <VoiceVolume voice={voice} />}
                {music && <MusicSettings music={music} />}
                {voice && (
                  <>
                    <h3 class="pause-section">{t("prefs.communication")}</h3>
                    <VoiceSettings voice={voice} />
                  </>
                )}
              </>
            )}
          </SettingsTabs>
        </div>
      )}
    </Modal>
  );
}
