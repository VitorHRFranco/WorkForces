import { describe, expect, it, vi } from "vitest";
import { allowPermission } from "../src/page/permissions.js";
import { ScreenCapture } from "../src/screen/capture.js";
import { CaptureGrant, GRANT_MS } from "../src/screen/grant.js";
import { isMirror } from "../src/screen/mirror.js";
import { asksSystem, hasSound, listSources } from "../src/screen/sources.js";

const EDITOR = { id: "window:10:0", name: "editor", display: null };

function setup() {
  const clock = { now: 1_000 };
  const calls: string[] = [];
  const log = (what: string) => (...args: unknown[]) => void calls.push([what, ...args.filter((arg) => typeof arg === "number")].join(" "));
  const grant = new CaptureGrant(() => clock.now);
  const capture = new ScreenCapture({
    grant,
    socket: { open: log("abre"), send: log("manda"), close: log("fecha"), closeAll: log("corta") },
    strip: { open: log("faixa"), viewers: log("vendo"), close: log("sem faixa") },
    reloadPage: () => void calls.push("recarrega"),
    stopPage: (byPerson) => void calls.push(byPerson ? "avisa: a pessoa parou" : "avisa: caiu"),
  });
  /** A pessoa escolheu, e a captura foi liberada. */
  const go = () => {
    grant.arm(EDITOR);
    return capture.started(capture.begin()!.turn, { whole: false, display: null });
  };
  return { clock, calls, grant, capture, go };
}
const packet = new Uint8Array([1]);

describe("licença de captura (#118)", () => {
  it("sem escolha não há captura; a escolha vale uma vez", () => {
    const { grant, capture } = setup();
    expect(capture.begin()).toBeNull();
    grant.arm(EDITOR);
    expect(capture.begin()?.choice).toEqual(EDITOR);
    expect(capture.begin()).toBeNull();
  });

  it("o som só acompanha a escolha em que foi marcado", () => {
    const { grant, capture } = setup();
    grant.arm(EDITOR, true);
    expect(capture.begin()?.sound).toBe(true);
    grant.arm(EDITOR);
    expect(capture.begin()?.sound).toBe(false);
  });

  it("só o Windows, do 10 2004 em diante, manda o som sem o do próprio app", () => {
    expect([hasSound("win32", "10.0.26300"), hasSound("win32", "10.0.19041"), hasSound("win32", "10.0.17763"), hasSound("linux", "6.6.87")]).toEqual([true, true, false, false]);
  });

  it("vence em 10 segundos", () => {
    const { grant, capture, clock } = setup();
    grant.arm("system");
    clock.now += GRANT_MS;
    expect(grant.armed()).toBe(false);
    expect(capture.begin()).toBeNull();
  });

  it("a permissão da página depende dela, e só vale para a página do app", () => {
    expect(allowPermission("display-capture", undefined, true, () => true)).toBe(true);
    expect(allowPermission("display-capture", undefined, true, () => false)).toBe(false);
    expect(allowPermission("display-capture", undefined, false, () => true)).toBe(false);
    expect(allowPermission("media", ["video"], true, () => true)).toBe(false);
  });
});

describe("a tela no ar (#118)", () => {
  it("a página só manda imagem depois de liberada, e a faixa abre junto", () => {
    const { calls, capture, go } = setup();
    capture.send(1, packet);
    capture.viewers(2);
    expect(calls).toEqual([]);
    go();
    capture.send(1, packet);
    capture.viewers(2);
    expect(calls).toEqual(["faixa", "manda 1", "vendo 2"]);
  });

  it("\"Parar\" corta o envio antes de avisar a página, e nada mais sai", () => {
    const { calls, capture, go } = setup();
    go();
    calls.length = 0;
    capture.stop(true);
    capture.send(1, packet);
    expect(calls).toEqual(["sem faixa", "corta", "avisa: a pessoa parou"]);
    go();
    capture.stop();
    expect(calls.at(-1)).toBe("avisa: caiu");
  });

  it("uma troca de tela que falha não derruba a de antes", () => {
    const { calls, grant, capture, go } = setup();
    go();
    calls.length = 0;
    // Escolheu, mas a captura foi negada: o `begin` aconteceu, e o `started` não.
    grant.arm(EDITOR);
    capture.begin();
    capture.send(1, packet);
    expect(calls).toEqual(["manda 1"]);
  });

  it("a página que para sozinha fecha a faixa e continua podendo assistir", () => {
    const { calls, capture, go } = setup();
    go();
    calls.length = 0;
    capture.ended();
    capture.send(1, packet);
    expect(calls).toEqual(["sem faixa"]);
  });
});

describe("a permissão do Chromium (#118)", () => {
  it("uma por escolha; usada por fora da nossa captura, a página recarrega", () => {
    vi.useFakeTimers();
    try {
      const { calls, grant, capture } = setup();
      expect(capture.permit()).toBe(false);
      grant.arm(EDITOR);
      expect(capture.permit()).toBe(true);
      expect(capture.begin()).not.toBeNull();
      vi.advanceTimersByTime(10_000);
      expect(calls).toEqual([]);

      grant.arm(EDITOR);
      expect([capture.permit(), capture.permit()]).toEqual([true, false]);
      // Nem parar nem escolher de novo salva a captura que passou por fora.
      capture.ended();
      grant.arm(EDITOR);
      expect(capture.permit()).toBe(false);
      vi.advanceTimersByTime(3_000);
      expect(calls.at(-1)).toBe("recarrega");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a escolha do sistema que responde tarde (Wayland, #118)", () => {
  it("depois de um fim, ou com outra captura pedida, ela não libera nada nem abre a faixa", () => {
    for (const end of ["stop", "ended"] as const) {
      const { calls, grant, capture } = setup();
      grant.arm("system");
      const old = capture.begin()!.turn;
      capture[end]();
      calls.length = 0;
      expect(capture.started(old, { whole: false, display: null }), end).toBe(false);
      expect(calls, end).toEqual([]);
    }
    const { grant, capture, go } = setup();
    grant.arm("system");
    const old = capture.begin()!.turn;
    expect(go()).toBe(true);
    expect(capture.started(old, { whole: false, display: null })).toBe(false);
  });

  it("o fim também derruba uma escolha ainda não usada", () => {
    const { grant, capture } = setup();
    grant.arm(EDITOR);
    capture.stop();
    expect(capture.begin()).toBeNull();
  });
});

describe("o que dá para mostrar (#118)", () => {
  const raw = (id: string, name: string, empty = false) => ({ id, name, thumbnail: { isEmpty: () => empty, toDataURL: () => `data:${id}` } });

  it("janelas antes das telas, sem as do próprio app nem as sem nome, e com o nome cortado", () => {
    const list = listSources([raw("screen:0:0", "Tela 1"), raw("window:10:0", " editor "), raw("window:7:0", "WorkForces"), raw("window:8:0", "  "), raw("window:9:0", "x".repeat(200), true)], ["window:7:1"]);
    expect(list.map(({ id, kind, name }) => [id, kind, name.length > 20 ? name.length : name])).toEqual([
      ["window:10:0", "window", "editor"],
      ["window:9:0", "window", 80],
      ["screen:0:0", "screen", "Tela 1"],
    ]);
    expect(list.map((source) => source.thumbnail)).toEqual(["data:window:10:0", "", "data:screen:0:0"]);
  });

  it("só no Wayland quem pergunta é o sistema", () => {
    expect(asksSystem("win32", { XDG_SESSION_TYPE: "wayland" })).toBe(false);
    expect(asksSystem("linux", { XDG_SESSION_TYPE: "wayland" })).toBe(true);
    expect(asksSystem("linux", { WAYLAND_DISPLAY: "wayland-0" })).toBe(true);
    expect(asksSystem("linux", { XDG_SESSION_TYPE: "x11", WAYLAND_DISPLAY: "wayland-0" })).toBe(false);
    expect(asksSystem("linux", {})).toBe(false);
  });
});

describe("espelho infinito (#118)", () => {
  it("só com o app no monitor mostrado inteiro; sem saber qual é, melhor avisar", () => {
    expect(isMirror(null, "1")).toBe(false);
    expect(isMirror({ whole: false, display: null }, "1")).toBe(false);
    expect(isMirror({ whole: true, display: "1" }, "1")).toBe(true);
    expect(isMirror({ whole: true, display: "2" }, "1")).toBe(false);
    expect(isMirror({ whole: true, display: null }, "1")).toBe(true);
  });

  it("o que está no ar é o da última troca, e nada depois do fim", () => {
    const { grant, capture, go } = setup();
    expect(capture.shown).toBeNull();
    go();
    grant.arm(EDITOR);
    capture.started(capture.begin()!.turn, { whole: true, display: "2" });
    expect(capture.shown).toEqual({ whole: true, display: "2" });
    capture.ended();
    expect(capture.shown).toBeNull();
  });
});
