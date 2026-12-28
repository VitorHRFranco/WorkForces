import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TODAY_DESIGN } from "@workforces/protocol";
import { HostSettingsStore, type HostSettings } from "../src/host/settings.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-host-"));
  file = join(dir, "host.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const settings: HostSettings = { name: "Loja", mode: "lan", port: 4600, lanAddress: "192.168.0.10", officePassword: null, hostAccount: null, pin: null, lastInviteHost: null, design: { plan: "rooms", look: "studio", floor: "wood" }, designBefore: TODAY_DESIGN };

describe("HostSettingsStore", () => {
  it("sem arquivo, get() dá null", () => {
    expect(HostSettingsStore.load(file, () => {}).get()).toBeNull();
  });

  it("save grava e recarrega", () => {
    HostSettingsStore.load(file, () => {}).save(settings);
    expect(HostSettingsStore.load(file, () => {}).get()).toEqual(settings);
  });

  it("remove apaga o arquivo, e get() volta a dar null (#164)", () => {
    const store = HostSettingsStore.load(file, () => {});
    store.save(settings);
    store.remove();
    expect(store.get()).toBeNull();
    expect(existsSync(file)).toBe(false);
    // De novo, sem arquivo: não reclama.
    expect(() => store.remove()).not.toThrow();
  });

  it("o host.json de antes do nome (com wanAddress) carrega com o pino, e a próxima gravação esquece o wanAddress", () => {
    const pin = "P".repeat(43);
    writeFileSync(file, JSON.stringify({ version: 1, mode: "wan", port: 4700, lanAddress: null, wanAddress: "x.ddns.net", pin, lastInviteHost: "1.2.3.4" }));
    const store = HostSettingsStore.load(file, () => {});
    expect(store.get()).toEqual({ name: null, mode: "wan", port: 4700, lanAddress: null, officePassword: null, hostAccount: null, pin, lastInviteHost: "1.2.3.4", design: TODAY_DESIGN, designBefore: null });
    store.save({ ...store.get()!, name: "Loja" });
    expect(JSON.parse(readFileSync(file, "utf8"))).not.toHaveProperty("wanAddress");
  });

  it.each([
    ["planta que este app não conhece", { ...settings.design, plan: "duplex" }],
    ["piso que este app não conhece", { ...settings.design, floor: "grama" }],
    ["nada", null],
  ])("com %s, o escritório abre como era antes das plantas, sem perder o resto (#126)", (_name, design) => {
    writeFileSync(file, JSON.stringify({ version: 1, ...settings, design, designBefore: design }));
    expect(HostSettingsStore.load(file, () => {}).get()).toEqual({ ...settings, design: TODAY_DESIGN, designBefore: null });
  });

  it.each([
    ["porta 80", { ...settings, port: 80 }],
    ["modo desconhecido", { ...settings, mode: "vpn" }],
  ])("arquivo com %s dá null, avisa e não apaga o arquivo", (_name, content) => {
    const text = JSON.stringify({ version: 1, ...content });
    writeFileSync(file, text);
    const logs: string[] = [];
    expect(HostSettingsStore.load(file, (m) => logs.push(m)).get()).toBeNull();
    expect(logs).toHaveLength(1);
    expect(readFileSync(file, "utf8")).toBe(text);
  });
});
