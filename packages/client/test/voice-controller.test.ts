import { DEFAULT_VOICE_PREFS, type VoicePrefs, type VoiceState } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PTT_IDLE_MS, SPEAKING_MS, VoiceController } from "../src/voice/controller";

const OPUS = new Uint8Array([1]);
beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

function setup(prefs: Partial<VoicePrefs> = {}) {
  const log = { states: [] as VoiceState[], saved: [] as VoicePrefs[], sent: 0, played: [] as number[], opened: [] as (string | null)[], reducing: [] as boolean[] };
  const world = { online: true, gain: 1, fail: null as Error | null, waitOpen: null as Promise<void> | null };
  const mic = {
    isOpen: false,
    sending: false,
    async open(id: string | null, noiseReduction: boolean) {
      log.opened.push(id);
      log.reducing.push(noiseReduction);
      await world.waitOpen;
      if (world.fail) throw world.fail;
      mic.isOpen = true;
    },
    close: () => void (mic.isOpen = false),
    setSending: (sending: boolean) => void (mic.sending = sending),
  };
  const controller = new VoiceController({
    mic,
    playback: { play: (id) => void log.played.push(id), remove: () => {}, stop: () => {}, setVolume: () => {}, setOutput: () => {} },
    link: { start: () => {}, stop: () => {}, send: () => world.online && ++log.sent > 0 },
    sendState: (state) => world.online && log.states.push(state) > 0,
    gainOf: () => world.gain,
    savePrefs: (saved) => void log.saved.push(saved),
    now: () => Date.now(),
  });
  controller.load({ ...DEFAULT_VOICE_PREFS, ...prefs });
  controller.enter();
  return { controller, mic, log, world };
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const failure = (name: string) => Object.assign(new Error(name), { name });

describe("alguém falando por perto, para a música do lounge (#125)", () => {
  it("vale enquanto se ouve a pessoa; quem está longe ou foi silenciado não conta", async () => {
    const { controller, world } = setup();
    expect(controller.hearingSomeone).toBe(false);
    controller.heard(7, 1, OPUS);
    expect(controller.hearingSomeone).toBe(true);
    await vi.advanceTimersByTimeAsync(SPEAKING_MS + 1);
    expect(controller.hearingSomeone).toBe(false);
    world.gain = 0;
    controller.heard(7, 2, OPUS);
    expect(controller.hearingSomeone).toBe(false);
    world.gain = 1;
    controller.toggleSilence(7);
    controller.heard(7, 3, OPUS);
    expect(controller.hearingSomeone).toBe(false);
  });
});

describe("o som da tela compartilhada (#118)", () => {
  it("segue o headset e o Ocupado", () => {
    const { controller, log } = setup();
    controller.playScreen(1, OPUS);
    expect(log.played).toEqual([0]);
    controller.toggleHearing();
    controller.playScreen(2, OPUS);
    controller.toggleHearing();
    controller.setBusy(true);
    controller.playScreen(3, OPUS);
    expect(log.played).toEqual([0]);
  });
});

describe("modo Ocupado (#106)", () => {
  it("cala os dois sentidos sem gravar nada, e a volta devolve o que havia", async () => {
    const { controller, mic, log } = setup();
    controller.press();
    await settle();
    expect(mic.isOpen).toBe(true);
    controller.setBusy(true);
    expect(log.states.at(-1)).toEqual({ hearing: false, mic: false });
    expect(mic).toMatchObject({ isOpen: false, sending: false });
    controller.heard(2, 1, OPUS);
    controller.press();
    controller.packet(OPUS);
    expect(log.played).toEqual([]);
    expect(log.sent).toBe(0);
    expect(log.saved).toEqual([]);
    controller.setBusy(false);
    expect(log.states.at(-1)).toEqual({ hearing: true, mic: true });
    expect(mic.sending).toBe(false);
  });

  it("quem já estava com o microfone mutado volta mutado", () => {
    const { controller, log } = setup();
    controller.toggleMic();
    controller.setBusy(true);
    controller.setBusy(false);
    expect(log.states.at(-1)).toEqual({ hearing: true, mic: false });
  });

  it("quem não ouvia volta sem ouvir, e reconectar em Ocupado continua calado", () => {
    const { controller, log } = setup({ hearing: false });
    controller.setBusy(true);
    controller.leave();
    controller.enter();
    expect(log.states.at(-1)).toEqual({ hearing: false, mic: false });
    controller.setBusy(false);
    expect(controller.state.hearing).toBe(false);
  });
});

describe("apertar para falar (#89)", () => {
  it("entra ouvindo, com o microfone fechado, e só transmite com a tecla", async () => {
    const { controller, mic, log } = setup();
    expect(log.states).toEqual([{ hearing: true, mic: true }]);
    expect(mic.isOpen).toBe(false);
    controller.packet(OPUS);
    expect(log.sent).toBe(0);
    controller.press();
    await settle();
    expect(mic).toMatchObject({ isOpen: true, sending: true });
    controller.packet(OPUS);
    expect(log.sent).toBe(1);
    expect(controller.talking).toBe(true);
    controller.release();
    expect(mic.sending).toBe(false);
    controller.packet(OPUS);
    expect(log.sent).toBe(1);
  });

  it("solta o microfone 30 s depois da última fala", async () => {
    const { controller, mic } = setup();
    controller.press();
    await settle();
    controller.release();
    await vi.advanceTimersByTimeAsync(PTT_IDLE_MS - 1);
    expect(mic.isOpen).toBe(true);
    controller.press();
    await vi.advanceTimersByTimeAsync(PTT_IDLE_MS * 2);
    expect(mic.isOpen).toBe(true);
    controller.release();
    await vi.advanceTimersByTimeAsync(PTT_IDLE_MS);
    expect(mic.isOpen).toBe(false);
  });

  it("mutado, a tecla não vale e o microfone fecha na hora", async () => {
    const { controller, mic, log } = setup();
    controller.press();
    await settle();
    controller.toggleMic();
    expect(mic).toMatchObject({ isOpen: false, sending: false });
    controller.release();
    controller.press();
    await settle();
    expect(mic.isOpen).toBe(false);
    expect(log.states.at(-1)).toEqual({ hearing: true, mic: false });
  });

  it("soltar a tecla enquanto o microfone ainda abre não deixa nada transmitindo", async () => {
    const { controller, mic, world } = setup();
    let open!: () => void;
    world.waitOpen = new Promise((resolve) => (open = resolve));
    controller.press();
    controller.release();
    open();
    await settle();
    expect(mic.sending).toBe(false);
    await vi.advanceTimersByTimeAsync(PTT_IDLE_MS);
    expect(mic.isOpen).toBe(false);
  });
});

describe("microfone aberto (#89)", () => {
  it("começa mutado a cada entrada, e ao voltar de uma queda também", async () => {
    const { controller, mic, log } = setup({ mode: "open" });
    expect(log.states).toEqual([{ hearing: true, mic: false }]);
    controller.toggleMic();
    await settle();
    expect(mic).toMatchObject({ isOpen: true, sending: true });
    controller.leave();
    expect(mic).toMatchObject({ isOpen: false, sending: false });
    controller.enter();
    await settle();
    expect(mic.isOpen).toBe(false);
    expect(log.states.at(-1)).toEqual({ hearing: true, mic: false });
  });

  it("trocar para o modo aberto nas Configurações não começa a transmitir sozinho", async () => {
    const { controller, mic, log } = setup();
    controller.setPrefs({ mode: "open" });
    await settle();
    expect(mic.isOpen).toBe(false);
    expect(log.saved.at(-1)?.mode).toBe("open");
    controller.setPrefs({ mode: "ptt" });
    expect(controller.micOn).toBe(true);
  });

  it("sem microfone, mostra o motivo, volta a mutado e o próximo clique tenta de novo", async () => {
    const { controller, mic, world } = setup({ mode: "open" });
    world.fail = failure("NotAllowedError");
    controller.toggleMic();
    await settle();
    expect(controller.error).toBe("blocked");
    expect(controller.micOn).toBe(false);
    world.fail = null;
    controller.toggleMic();
    await settle();
    expect(controller.error).toBeNull();
    expect(mic.isOpen).toBe(true);
  });

  it("o microfone desconectado no meio da fala reabre; sem nenhum outro, avisa", async () => {
    const { controller, mic, world, log } = setup({ mode: "open", micId: "fone" });
    controller.toggleMic();
    await settle();
    mic.isOpen = false;
    controller.micLost();
    await settle();
    expect(mic.isOpen).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    world.fail = failure("NotFoundError");
    mic.isOpen = false;
    controller.micLost();
    await settle();
    expect(controller.error).toBe("none");
    expect(controller.micOn).toBe(false);
    expect(log.opened).toHaveLength(3);
  });
});

describe("sem surpresa (#89)", () => {
  it("testando o microfone nas Configurações, nada sai; depois do teste, volta", async () => {
    const { controller, mic, log } = setup({ mode: "open" });
    controller.toggleMic();
    await settle();
    controller.setTesting(true);
    expect(mic.sending).toBe(false);
    controller.packet(OPUS);
    expect(log.sent).toBe(0);
    controller.setTesting(false);
    await settle();
    expect(mic.sending).toBe(true);
  });

  it("uma queda da conexão não desmuta quem se mutou no apertar para falar", () => {
    const { controller, log } = setup();
    controller.toggleMic();
    controller.leave();
    controller.enter();
    expect(controller.micOn).toBe(false);
    expect(log.states.at(-1)).toEqual({ hearing: true, mic: false });
  });

  it("microfone que cai assim que abre não fica reabrindo para sempre", async () => {
    const { controller, mic, log } = setup({ mode: "open" });
    controller.toggleMic();
    await settle();
    for (let i = 0; i < 10; i++) {
      if (!mic.isOpen) break;
      mic.isOpen = false;
      controller.micLost();
      await settle();
    }
    expect(log.opened).toHaveLength(2);
    expect(controller.error).toBe("failed");
    expect(controller.micOn).toBe(false);
  });
});

describe("headset (#89)", () => {
  it("mutado, não toca nada, muta junto o microfone, e ao desmutar ele volta ao que era", async () => {
    const { controller, mic, log } = setup({ mode: "open" });
    controller.toggleMic();
    await settle();
    controller.toggleHearing();
    expect(mic.isOpen).toBe(false);
    expect(log.states.at(-1)).toEqual({ hearing: false, mic: false });
    controller.heard(7, 1, OPUS);
    expect(log.played).toEqual([]);
    expect(log.saved.at(-1)?.hearing).toBe(false);
    controller.toggleHearing();
    await settle();
    expect(mic.isOpen).toBe(true);
    controller.heard(7, 1, OPUS);
    expect(log.played).toEqual([7]);
  });

  it("com o headset mutado, o botão do microfone desmuta os dois", () => {
    const { controller } = setup({ hearing: false });
    expect(controller.state).toEqual({ hearing: false, mic: false });
    controller.toggleMic();
    expect(controller.state).toEqual({ hearing: true, mic: true });
  });
});

describe("quem está falando (#89)", () => {
  it("acende com a voz e apaga no silêncio; longe demais não acende; silenciada não toca", async () => {
    const { controller, log, world } = setup();
    const changes = vi.fn();
    controller.subscribe(changes);
    controller.heard(7, 1, OPUS);
    controller.heard(7, 2, OPUS);
    expect(controller.isSpeaking(7)).toBe(true);
    expect(changes).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(300);
    controller.tick();
    expect(controller.isSpeaking(7)).toBe(false);
    expect(changes).toHaveBeenCalledTimes(2);
    world.gain = 0;
    controller.heard(8, 1, OPUS);
    expect(controller.isSpeaking(8)).toBe(false);
    world.gain = 1;
    log.played.length = 0;
    controller.toggleSilence(7);
    controller.heard(7, 3, OPUS);
    expect(log.played).toEqual([]);
    controller.toggleSilence(7);
    controller.heard(7, 4, OPUS);
    expect(log.played).toEqual([7]);
  });

  it("um estado que não saiu (limite de envio) vai de novo", () => {
    const { controller, log, world } = setup();
    world.online = false;
    controller.toggleMic();
    expect(log.states).toHaveLength(1);
    world.online = true;
    controller.tick();
    controller.tick();
    expect(log.states).toEqual([
      { hearing: true, mic: true },
      { hearing: true, mic: false },
    ]);
  });

  it("ligar ou desligar a redução de ruído no meio da fala reabre o microfone com a escolha nova", async () => {
    const { controller, mic, log } = setup();
    controller.press();
    await vi.advanceTimersByTimeAsync(0);
    controller.setPrefs({ noiseReduction: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(log.reducing).toEqual([true, false]);
    expect(mic.isOpen).toBe(true);
  });
});
