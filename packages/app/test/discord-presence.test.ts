import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiscordActivity } from "../src/discord/ipc.js";
import { activityOf, DISCORD_CLIENT_ID, DiscordPresence, GAP_MS, REJOIN_MS, RETRY_MS, type PresenceState } from "../src/discord/presence.js";

const START = 1_800_000_000_000;

describe("o que aparece no perfil (#161)", () => {
  it("o aplicativo do Discord está preenchido", () => {
    expect(DISCORD_CLIENT_ID).toMatch(/^\d{17,20}$/);
  });

  it("em português: no escritório, os agentes trabalhando, desde quando e o site", () => {
    expect(activityOf({ since: START + 900, working: 3 }, "pt-BR")).toEqual({
      details: "No escritório",
      state: "3 agentes trabalhando",
      timestamps: { start: START / 1000 },
      assets: { large_image: "logo", large_text: "WorkForces" },
      buttons: [{ label: "Conhecer o WorkForces", url: "https://vitorhrfranco.github.io/WorkForces/pt/" }],
    });
  });

  it("em inglês, com um só agente e com nenhum", () => {
    const one = activityOf({ since: START, working: 1 }, "en");
    expect(one).toMatchObject({ details: "In the office", state: "1 agent working", buttons: [{ label: "Get WorkForces", url: "https://vitorhrfranco.github.io/WorkForces/" }] });
    expect(activityOf({ since: START, working: 0 }, "en")).not.toHaveProperty("state");
  });

  it("o botão cabe no limite do Discord", () => {
    for (const lang of ["pt-BR", "en"] as const) expect(activityOf({ since: START, working: 0 }, lang).buttons[0]!.label.length).toBeLessThanOrEqual(32);
  });
});

describe("quando aparece (#161)", () => {
  beforeEach(() => vi.useFakeTimers({ now: START }));
  afterEach(() => vi.useRealTimers());

  function setup(found = true) {
    const discord = { found };
    const sent: (DiscordActivity | null)[] = [];
    const links: { drop(): void; closed: boolean }[] = [];
    const presence = new DiscordPresence({
      open: (onClose) => {
        const link = { drop: onClose, closed: false };
        links.push(link);
        return {
          connect: async () => discord.found,
          send: (activity) => void sent.push(activity),
          close: () => void (link.closed = true),
        };
      },
      now: () => Date.now(),
    });
    let state: PresenceState = { on: true, office: null, working: 0, lang: "pt-BR" };
    const update = async (change: Partial<PresenceState>) => {
      state = { ...state, ...change };
      presence.update(state);
      await vi.advanceTimersByTimeAsync(0);
    };
    return { discord, sent, links, presence, update };
  }
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const states = (sent: (DiscordActivity | null)[]) => sent.map((activity) => activity && (activity.state ?? "-"));

  it("desligado ou fora do escritório, nem procura o Discord", async () => {
    const { links, update } = setup();
    await update({});
    await update({ on: false, office: "a" });
    await pass(RETRY_MS * 3);
    expect(links).toHaveLength(0);
  });

  it("entrar mostra na hora; várias mudanças seguidas viram uma, com a última", async () => {
    const { sent, update } = setup();
    await update({ office: "a" });
    expect(states(sent)).toEqual(["-"]);
    for (const working of [1, 2, 3, 4, 5]) await update({ working });
    expect(sent).toHaveLength(1);
    await pass(GAP_MS - 1);
    expect(sent).toHaveLength(1);
    await pass(1);
    expect(states(sent)).toEqual(["-", "5 agentes trabalhando"]);
  });

  it("nada mudou, ou mudou e voltou: não manda de novo", async () => {
    const { sent, update } = setup();
    await update({ office: "a" });
    await update({});
    await update({ working: 1 });
    await update({ working: 0 });
    await pass(GAP_MS * 3);
    expect(sent).toHaveLength(1);
  });

  it("depois de um tempo quieto, a mudança vai na hora", async () => {
    const { sent, update } = setup();
    await update({ office: "a" });
    await pass(GAP_MS);
    await update({ working: 2 });
    expect(states(sent)).toEqual(["-", "2 agentes trabalhando"]);
    await update({ lang: "en" });
    await pass(GAP_MS);
    expect(sent.at(-1)).toMatchObject({ details: "In the office", state: "2 agents working" });
  });

  it.each([
    ["desligar", { on: false }],
    ["sair do escritório", { office: null }],
  ])("%s limpa na hora, e nada na fila acende de novo", async (_name, change) => {
    const { sent, links, update } = setup();
    await update({ office: "a" });
    await update({ working: 2 });
    await update(change);
    expect(states(sent)).toEqual(["-", null]);
    expect(links[0]!.closed).toBe(true);
    await pass(RETRY_MS * 3);
    expect(sent).toHaveLength(2);
    expect(links).toHaveLength(1);
  });

  it("fechar o app limpa, e nem uma mudança depois mostra de novo", async () => {
    const { sent, links, presence, update } = setup();
    await update({ office: "a" });
    presence.stop();
    expect(sent.at(-1)).toBeNull();
    await update({ working: 1 });
    await pass(RETRY_MS * 3);
    expect(sent).toHaveLength(2);
    expect(links).toHaveLength(1);
  });

  it("sair antes de o Discord responder não mostra nada", async () => {
    const { sent, links, presence } = setup();
    presence.update({ on: true, office: "a", working: 0, lang: "en" });
    presence.update({ on: true, office: null, working: 0, lang: "en" });
    await pass(RETRY_MS * 3);
    expect(sent).toEqual([]);
    expect(links).toHaveLength(1);
    expect(links[0]!.closed).toBe(true);
  });

  it("sem Discord, tenta de tempo em tempo; quando ele abre, mostra o estado de agora", async () => {
    const { discord, sent, links, update } = setup(false);
    await update({ office: "a" });
    await update({ working: 1 });
    expect(links).toHaveLength(1);
    await pass(RETRY_MS);
    expect(links).toHaveLength(2);
    discord.found = true;
    await update({ working: 4 });
    await pass(RETRY_MS);
    expect(states(sent)).toEqual(["4 agentes trabalhando"]);
    expect(sent[0]!.timestamps.start).toBe(START / 1000);
  });

  it("o Discord fecha e abre: o perfil volta sozinho", async () => {
    const { sent, links, update } = setup();
    await update({ office: "a" });
    links[0]!.drop();
    await pass(RETRY_MS);
    expect(links).toHaveLength(2);
    expect(states(sent)).toEqual(["-", "-"]);
  });

  it("o tempo é o do escritório: segue numa queda curta de rede e ao religar a opção, e recomeça em outro", async () => {
    const { sent, update } = setup();
    const since = () => (sent.at(-1) as DiscordActivity).timestamps.start - START / 1000;
    await update({ office: "a" });
    await pass(40_000);
    await update({ office: null });
    await pass(REJOIN_MS);
    await update({ office: "a" });
    expect(since()).toBe(0);
    await update({ on: false });
    await pass(GAP_MS);
    await update({ on: true });
    expect(since()).toBe(0);
    await update({ office: null });
    await pass(REJOIN_MS + 1_000);
    await update({ office: "a" });
    expect(since()).toBe((40_000 + REJOIN_MS + GAP_MS + REJOIN_MS + 1_000) / 1000);
    await pass(GAP_MS);
    await update({ office: "b" });
    expect(since()).toBe((40_000 + REJOIN_MS + GAP_MS + REJOIN_MS + 1_000 + GAP_MS) / 1000);
  });
});
