import { DEFAULT_MUSIC, type AppBridge, type MusicState, type SoundPrefs } from "@workforces/protocol";
import { LoungeMusic, type MusicScene } from "./lounge-music";
import { FilePlayer, type MusicHook, type OutputPlayer } from "./music-player";

const TICK_MS = 100;

/** Onde a pessoa está e o que ela ouve agora; a saída de som é a das vozes. */
export interface MusicWorld extends MusicScene {
  outputId: string | null;
}

/** A música do lounge na página do escritório (#125): junta as regras, o tocador e a escolha da pessoa. */
export interface Music {
  readonly prefs: SoundPrefs;
  /** As preferências já vieram do computador: antes disso nada toca, para quem desligou não ouvir nada. */
  readonly loaded: boolean;
  sync(state: MusicState | null): void;
  now: LoungeMusic["now"];
  /** Vale na hora, sem gravar (arrastando o volume). */
  preview(prefs: SoundPrefs): void;
  /** Vale na hora e fica gravado; se não der para gravar, volta ao que estava. */
  save(prefs: SoundPrefs): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export function createMusic(stored: AppBridge["prefs"]["music"] | undefined, world: () => MusicWorld, player: OutputPlayer = new FilePlayer()): Music {
  const rules = new LoungeMusic(player);
  const listeners = new Set<() => void>();
  let prefs = DEFAULT_MUSIC;
  /** O que está no perfil: para onde voltar se a gravação falhar. */
  let kept = prefs;
  let writes = 0;
  let loaded = false;
  let disposed = false;
  let outputId: string | null = null;

  const apply = (next: SoundPrefs) => {
    prefs = next;
    rules.setPrefs(next);
    for (const listener of listeners) listener();
  };
  const tick = () => {
    if (!loaded) return;
    const now = world();
    if (now.outputId !== outputId) player.setOutput((outputId = now.outputId));
    rules.update(now);
  };
  void (stored ? stored.get() : Promise.resolve(DEFAULT_MUSIC))
    .catch(() => DEFAULT_MUSIC)
    .then((read) => {
      if (disposed) return;
      loaded = true;
      kept = read;
      apply(read);
      tick();
    });
  const ticker = setInterval(tick, TICK_MS);
  const onDevices = () => player.devicesChanged();
  globalThis.navigator?.mediaDevices?.addEventListener("devicechange", onDevices);
  if (typeof window !== "undefined") (window as Window & { __wfMusic?: MusicHook }).__wfMusic = { state: () => player.state() };

  return {
    get prefs() {
      return prefs;
    },
    get loaded() {
      return loaded;
    },
    sync: (state) => {
      rules.sync(state);
      for (const listener of listeners) listener();
    },
    now: () => rules.now(),
    preview: apply,
    save: (next) => {
      const before = kept;
      const write = ++writes;
      kept = next;
      apply(next);
      void stored?.set(next).catch(() => {
        // Uma gravação mais nova já valeu: não desfaz a dela.
        if (write !== writes) return;
        kept = before;
        apply(before);
      });
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose: () => {
      disposed = true;
      clearInterval(ticker);
      globalThis.navigator?.mediaDevices?.removeEventListener("devicechange", onDevices);
      listeners.clear();
      rules.dispose();
      player.close();
    },
  };
}
