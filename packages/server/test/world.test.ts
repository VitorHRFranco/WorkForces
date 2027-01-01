import { LEGACY } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { World } from "../src/realtime/world.js";
import { officeMap } from "./helpers/setup.js";

const ana = { id: 1, name: "ana" };

describe("World: presença", () => {
  it("entra na entrada, anda dentro dos limites do mapa e volta onde estava", () => {
    const map = officeMap();
    const world = new World(map, new Map());
    expect(world.join(ana, null)).toEqual({ id: 1, name: "ana", x: map.spawn.x, y: map.spawn.y, dir: "down", moving: false, appearance: null });
    expect(world.isOnline(1)).toBe(true);
    expect(world.move(1, 99_999, -5, "right", true)).toEqual({ player: { id: 1, name: "ana", x: map.widthPx, y: 0, dir: "right", moving: true, appearance: null }, refused: false });
    expect(world.move(2, 10, 10, "up", true)).toBeNull();
    world.leave(1);
    expect(world.isOnline(1)).toBe(false);
    expect(world.online()).toEqual([]);
    expect(world.join(ana, null)).toMatchObject({ x: map.widthPx, y: 0, dir: "right", moving: false });
    expect(world.position(1)).toEqual({ x: map.widthPx, y: 0 });
  });

  it("o id do jogador é o da conta e não muda ao sair e voltar: a porta do cliente reconhece a reconexão (#65)", () => {
    const world = new World(officeMap(), new Map());
    const bia = { id: 42, name: "bia" };
    expect(world.join(bia, null).id).toBe(42);
    world.leave(42);
    expect(world.join(bia, null).id).toBe(42);
  });
});

describe("World: aparência", () => {
  it("o jogador entra com a aparência dada, ou com null", () => {
    const world = new World(officeMap(), new Map());
    expect(world.join(ana, LEGACY[1]!).appearance).toEqual(LEGACY[1]);
    expect(world.join({ id: 2, name: "bia" }, null).appearance).toBeNull();
  });

  it("setAppearance troca a de quem está online e dá null para quem não está", () => {
    const world = new World(officeMap(), new Map());
    world.join(ana, LEGACY[1]!);
    expect(world.setAppearance(1, LEGACY[2]!)?.appearance).toEqual(LEGACY[2]);
    expect(world.online()[0]!.appearance).toEqual(LEGACY[2]);
    expect(world.setAppearance(9, LEGACY[2]!)).toBeNull();
  });

  it("quem volta aparece com a aparência do join, na posição em que saiu", () => {
    const world = new World(officeMap(), new Map());
    world.join(ana, LEGACY[1]!);
    world.move(1, 50, 60, "left", false);
    world.leave(1);
    const back = world.join(ana, LEGACY[4]!);
    expect(back.appearance).toEqual(LEGACY[4]);
    expect(back).toMatchObject({ x: 50, y: 60, dir: "left" });
  });
});

describe("World: proximidade", () => {
  it("assiste quem está na zona da mesa do dono, com folga de 1 tile", () => {
    const map = officeMap();
    const world = new World(map, new Map([["mesa-1", { id: 2, name: "bia" }]]));
    world.join(ana, null);
    const zone = map.desks[0]!.zone;
    world.move(1, zone.x + 10, zone.y + 10, "up", false);
    expect(world.canWatch(1, 2)).toBe(true);
    world.move(1, zone.x + zone.width + map.tileSize, zone.y + 10, "up", false);
    expect(world.canWatch(1, 2)).toBe(true);
    world.move(1, zone.x + zone.width + map.tileSize + 1, zone.y + 10, "up", false);
    expect(world.canWatch(1, 2)).toBe(false);
    expect(world.canWatch(1, 3)).toBe(false); // dono sem mesa
    expect(world.canWatch(4, 2)).toBe(false); // quem assiste não está online
  });
});

describe("World: chat", () => {
  it("guarda só as últimas 200 mensagens, com id crescente", () => {
    const world = new World(officeMap(), new Map());
    for (let i = 1; i <= 205; i++) world.addChat(ana, `mensagem ${i}`, i);
    const chat = world.chat();
    expect(chat).toHaveLength(200);
    expect(chat[0]).toEqual({ id: 6, fromId: 1, name: "ana", text: "mensagem 6", at: 6 });
    expect(chat.at(-1)?.id).toBe(205);
    chat.pop();
    expect(world.chat()).toHaveLength(200);
  });
});

describe("renamePlayer", () => {
  it("troca o nome do jogador e da mesa, e o chat que vem depois usa o nome novo (o socket guarda o usuário de quando conectou)", () => {
    const world = new World(officeMap(), new Map());
    world.join(ana, null);
    const deskId = world.map.desks[0]!.id;
    world.setDesk(ana, deskId);
    world.renamePlayer(ana.id, "Chefe");
    expect(world.online().find((p) => p.id === ana.id)).toMatchObject({ name: "Chefe" });
    expect(world.desks().find((d) => d.id === deskId)).toMatchObject({ ownerName: "Chefe" });
    expect(world.addChat(ana, "oi", 1)).toMatchObject({ name: "Chefe" });
  });
});

describe("World: status (#60)", () => {
  it("guarda o status de quem está online, só acusa mudança quando muda e omite available no online()", () => {
    const world = new World(officeMap(), new Map());
    expect(world.setStatus(1, "busy")).toBe(false); // offline
    world.join(ana, null);
    expect(world.online()[0]!.status).toBeUndefined();
    expect(world.setStatus(1, "available")).toBe(false);
    expect(world.setStatus(1, "busy")).toBe(true);
    expect(world.setStatus(1, "busy")).toBe(false);
    expect(world.online()[0]!.status).toBe("busy");
    // Segunda aba da mesma pessoa (já online) mantém o status.
    expect(world.join(ana, null).status).toBe("busy");
    expect(world.online()[0]!.status).toBe("busy");
    // Voltar para available remove o campo status de online().
    expect(world.setStatus(1, "available")).toBe(true);
    expect(world.online()[0]!.status).toBeUndefined();
    // Sair e entrar de novo volta sem status.
    expect(world.setStatus(1, "away")).toBe(true);
    world.leave(1);
    expect(world.join(ana, null).status).toBeUndefined();
    expect(world.online()[0]!.status).toBeUndefined();
  });

  it("o foco (#177) só existe em Ocupado: muda sozinho, e some ao trocar de status ou sair", () => {
    const world = new World(officeMap(), new Map());
    world.join(ana, null);
    expect(world.setStatus(1, "busy", { until: 5_000 })).toBe(true);
    expect(world.online()[0]).toMatchObject({ status: "busy", focus: { until: 5_000 } });
    expect(world.focusOf(1)).toEqual({ until: 5_000 });
    expect(world.setStatus(1, "busy", { until: 5_000 })).toBe(false);
    expect(world.setStatus(1, "busy", { until: null })).toBe(true);
    // De Em foco para Ocupado, e de volta a Disponível.
    expect(world.setStatus(1, "busy")).toBe(true);
    expect(world.online()[0]!.focus).toBeUndefined();
    expect(world.setStatus(1, "available", { until: null })).toBe(true);
    expect(world.focusOf(1)).toBeNull();
    world.setStatus(1, "busy", { until: null });
    world.leave(1);
    expect(world.join(ana, null).focus).toBeUndefined();
  });
});

describe("World: estilo da mesa (#63)", () => {
  const style = { v: 1, desk: "black", laptop: "dark", plant: "bromeliad", toy: "duck" } as const;

  it("a mesa leva o estilo do dono; quem não tem mesa não muda nada", () => {
    const world = new World(officeMap(), new Map([["mesa-1", { id: 1, name: "ana" }]]), new Set(), new Map([[1, style]]));
    expect(world.desks()[0]).toMatchObject({ id: "mesa-1", ownerId: 1, style });
    expect(world.desks()[1]!.style).toBeUndefined();
    const other = { v: 1, desk: "white", laptop: "light", plant: "none", toy: "none" } as const;
    expect(world.setDeskStyle(1, other)).toEqual([expect.objectContaining({ id: "mesa-1", style: other })]);
    expect(world.setDeskStyle(2, other)).toEqual([]);
    // O estilo segue a pessoa: trocar de mesa leva junto.
    world.setDesk({ id: 2, name: "bia" }, "mesa-2");
    expect(world.desks()[1]!.style).toEqual(other);
  });
});
