import { TODAY_DESIGN, type OfficeSummary } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import type { HostStatus } from "@workforces/protocol";
import { launcherMenu, mineInfo, mineNote, occupancyLine, stageName } from "../src/pages/launcher/launcher-menu";
import { setLang } from "../src/i18n";

// Os textos esperados aqui estão em português.
setLang("pt-BR");

const office = (id: string, extra: Partial<OfficeSummary> = {}): OfficeSummary => ({
  id,
  url: `https://${id}.exemplo`,
  host: `${id}.exemplo`,
  name: null,
  userName: "ana",
  loggedIn: true,
  hosted: false,
  pinned: false,
  lastUsed: false,
  ...extra,
});

describe("o menu da tela inicial", () => {
  it("sem nenhum escritório, é o da primeira vez", () => {
    expect(launcherMenu([])).toEqual({ mode: "primeira", continueId: null, savedCount: 0 });
  });

  it("com o escritório deste computador configurado, mesmo sem entrada salva, é o normal (para achar o Ligar e entrar)", () => {
    expect(launcherMenu([], { hasHost: true }).mode).toBe("normal");
  });

  it("o Continuar abre o último usado; sem último, o primeiro de fora", () => {
    expect(launcherMenu([office("a"), office("b", { lastUsed: true })])).toEqual({ mode: "normal", continueId: "b", savedCount: 2 });
    expect(launcherMenu([office("a"), office("b")]).continueId).toBe("a");
  });

  it("o Continuar nunca aponta para o escritório deste computador", () => {
    expect(launcherMenu([office("h", { hosted: true, lastUsed: true }), office("a")])).toEqual({ mode: "normal", continueId: "a", savedCount: 1 });
    expect(launcherMenu([office("h", { hosted: true })])).toEqual({ mode: "normal", continueId: null, savedCount: 0 });
  });
});

const host = (extra: Partial<HostStatus>): HostStatus => ({
  created: true,
  state: "off",
  settings: null,
  inviteOrigin: null,
  addresses: [],
  addressChanged: null,
  wan: null,
  error: null,
  portBusy: false,
  askingFirewall: false,
  ...extra,
});

describe("o post-it do escritório deste computador", () => {
  it("enquanto o status do host não chegou, nenhum dos dois (nem Criar, nem Meu)", () => {
    expect(mineNote(null, false)).toBeNull();
  });

  it("sem escritório neste computador, Criar escritório; com ele, Meu escritório e o estado", () => {
    expect(mineNote(host({ created: false }), false)).toEqual({ kind: "criar" });
    expect(mineNote(host({ state: "on" }), false)).toEqual({ kind: "meu", line: "● ligado" });
    expect(mineNote(host({ state: "off" }), false)).toEqual({ kind: "meu", line: "desligado" });
    expect(mineNote(host({ state: "starting" }), false)).toEqual({ kind: "meu", line: "ligando…" });
  });

  it("se a leitura do host falhou, não oferece Criar escritório por engano", () => {
    expect(mineNote(null, true)).toEqual({ kind: "meu", line: "não consegui ler" });
  });
});

describe("avisos e nome da tela inicial", () => {
  it("o post-it de Meu escritório avisa de erro e de endereço mudado", () => {
    expect(mineNote(host({ state: "on", error: "porta ocupada" }), false)).toEqual({ kind: "meu", line: "⚠ com erro" });
    expect(mineNote(host({ state: "on", addressChanged: { from: "a", to: "b" } }), false)).toEqual({ kind: "meu", line: "endereço mudou" });
  });

  it("o nome do palco: o do último usado; se ele foi esquecido, o do Continuar", () => {
    expect(stageName([office("a", { userName: "ana" }), office("b", { userName: "bia", lastUsed: true })], "b")).toBe("bia");
    expect(stageName([office("a", { userName: "ana" })], "a")).toBe("ana");
    expect(stageName([], null)).toBeNull();
  });
});

describe("as informações de Meu escritório", () => {
  const lan = { name: "Loja", mode: "lan" as const, port: 4601, lanAddress: "192.168.0.10", hasOfficePassword: false, design: TODAY_DESIGN };
  const wan = { ...lan, mode: "wan" as const, port: 4600 };

  it("LAN ligado: por onde os convidados entram", () => {
    expect(mineInfo(host({ state: "on", settings: lan, inviteOrigin: "https://192.168.0.10:4601" }))).toEqual(["Os convidados entram por 192.168.0.10:4601"]);
  });

  it("WAN sem IP do roteador e sem a porta aberta: as duas linhas, sem ensinar nada", () => {
    expect(
      mineInfo(host({ state: "on", settings: wan, inviteOrigin: "https://192.168.0.10:4600", wan: { mapping: "no-gateway", via: null, externalIp: null, notPublic: false } })),
    ).toEqual(["O roteador não informou o IP público; os convidados entram com o seu IP e a porta 4600.", "O roteador não abriu a porta 4600 sozinho."]);
  });

  it("WAN com a porta aberta e IP público: o endereço e por qual protocolo ela abriu (#51)", () => {
    expect(
      mineInfo(host({ state: "on", settings: wan, inviteOrigin: "https://187.42.10.7:4600", wan: { mapping: "mapped", via: "nat-pmp", externalIp: "187.42.10.7", notPublic: false } })),
    ).toEqual(["Os convidados entram por 187.42.10.7:4600", "O roteador abriu a porta 4600 por NAT-PMP."]);
  });

  it("WAN com IP que não é público (CGNAT): uma linha diz que o IP informado não é público, e como entrar (#43)", () => {
    expect(
      mineInfo(host({ state: "on", settings: wan, inviteOrigin: "https://192.168.0.10:4600", wan: { mapping: "mapped", via: "upnp", externalIp: "100.70.1.2", notPublic: true } })),
    ).toEqual(["O IP que o roteador informa (100.70.1.2) não é público; os convidados entram com o seu IP e a porta 4600.", "O roteador abriu a porta 4600 por UPnP."]);
  });

  it("com senha do escritório, avisa que ela é pedida para criar conta (#42)", () => {
    expect(mineInfo(host({ state: "on", settings: { ...lan, hasOfficePassword: true }, inviteOrigin: "https://192.168.0.10:4601" }))).toEqual([
      "Os convidados entram por 192.168.0.10:4601",
      "Pede senha para criar conta",
    ]);
  });

  it("desligado: nenhuma linha", () => {
    expect(mineInfo(host({ state: "off", settings: lan }))).toEqual([]);
  });
});

describe("occupancyLine (#70)", () => {
  it("diz online e mesas ocupadas do total", () => {
    setLang("pt-BR");
    expect(occupancyLine({ online: 2, desksTaken: 6, desksTotal: 8 })).toBe("2 online · 6/8 mesas");
    setLang("en");
    expect(occupancyLine({ online: 2, desksTaken: 6, desksTotal: 8 })).toBe("2 online · 6/8 desks");
    setLang("pt-BR");
  });

  it("sem o número de pessoas online (quem não tem conta), só as mesas", () => {
    expect(occupancyLine({ desksTaken: 6, desksTotal: 8 })).toBe("6/8 mesas");
    setLang("en");
    expect(occupancyLine({ desksTaken: 6, desksTotal: 8 })).toBe("6/8 desks");
    setLang("pt-BR");
  });
});
