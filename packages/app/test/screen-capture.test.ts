import { describe, expect, it } from "vitest";
import { allowPermission } from "../src/page/permissions.js";
import { ScreenCapture } from "../src/screen/capture.js";
import { CaptureGrant, GRANT_MS } from "../src/screen/grant.js";
import { asksSystem, listSources } from "../src/screen/sources.js";

const EDITOR = { id: "window:10:0", name: "editor" };

function setup() {
  const clock = { now: 1_000 };
  const calls: string[] = [];
  const log = (what: string) => (...args: unknown[]) => void calls.push([what, ...args.filter((arg) => typeof arg === "number")].join(" "));
  const grant = new CaptureGrant(() => clock.now);
  const capture = new ScreenCapture({
    grant,
    socket: { open: log("abre"), send: log("manda"), close: log("fecha"), closeAll: log("corta") },
    strip: { open: log("faixa"), viewers: log("vendo"), close: log("sem faixa") },
    stopPage: (byPerson) => void calls.push(byPerson ? "avisa: a pessoa parou" : "avisa: caiu"),
  });
  return { clock, calls, grant, capture };
}
const packet = new Uint8Array([1]);

describe("licença de captura (#118)", () => {
  it("sem escolha não há captura; a escolha vale uma vez", () => {
    const { grant, capture } = setup();
    expect(capture.begin()).toBeNull();
    grant.arm(EDITOR);
    expect(capture.begin()).toEqual(EDITOR);
    expect(capture.begin()).toBeNull();
  });

  it("vence em 10 segundos", () => {
    const { grant, capture, clock } = setup();
    grant.arm("system");
    clock.now += GRANT_MS;
    expect(grant.armed()).toBe(false);
    expect(capture.begin()).toBeNull();
  });

  it("a permissão da página depende dela, e só vale para a página do app", () => {
    expect(allowPermission("display-capture", undefined, true, true)).toBe(true);
    expect(allowPermission("display-capture", undefined, true, false)).toBe(false);
    expect(allowPermission("display-capture", undefined, false, true)).toBe(false);
    expect(allowPermission("media", ["video"], true, true)).toBe(false);
  });
});

describe("a tela no ar (#118)", () => {
  it("a página só manda imagem depois de liberada, e a faixa abre junto", () => {
    const { calls, capture } = setup();
    capture.send(1, packet);
    capture.viewers(2);
    expect(calls).toEqual([]);
    capture.started();
    capture.send(1, packet);
    capture.viewers(2);
    expect(calls).toEqual(["faixa", "manda 1", "vendo 2"]);
  });

  it("\"Parar\" corta o envio antes de avisar a página, e nada mais sai", () => {
    const { calls, capture } = setup();
    capture.started();
    calls.length = 0;
    capture.stop(true);
    capture.send(1, packet);
    expect(calls).toEqual(["sem faixa", "corta", "avisa: a pessoa parou"]);
    capture.started();
    capture.stop();
    expect(calls.at(-1)).toBe("avisa: caiu");
  });

  it("a página que para sozinha fecha a faixa e continua podendo assistir", () => {
    const { calls, capture } = setup();
    capture.started();
    calls.length = 0;
    capture.ended();
    capture.send(1, packet);
    expect(calls).toEqual(["sem faixa"]);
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
