import type { AgentInfo, DeskInfo, OfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { layoutDesks, liftClear, plateStack, robotLook } from "../src/game/desk-layout";
import { setLang } from "../src/i18n";

// Os textos esperados aqui estão em português.
setLang("pt-BR");

const map: OfficeMap = {
  tileSize: 16,
  cols: 20,
  rows: 10,
  widthPx: 320,
  heightPx: 160,
  backgroundColor: null,
  walls: [],
  spawn: { x: 8, y: 8 },
  tilesetImage: "tiles.png",
  seats: [],
  props: [],
  rooms: [], doors: [], doorStyle: "wood", boards: [],
  music: [],
  desks: [
    { id: "mesa-1", zone: { x: 0, y: 0, width: 96, height: 64 }, slots: [{ x: 40, y: 8 }, { x: 56, y: 8 }, { x: 56, y: 24 }] },
    { id: "mesa-2", zone: { x: 112, y: 0, width: 96, height: 64 }, slots: [{ x: 150, y: 8 }] },
    { id: "mesa-3", zone: { x: 224, y: 0, width: 96, height: 64 }, slots: [] },
  ],
};
const desks = new Map<string, DeskInfo>([
  ["mesa-1", { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false }],
  ["mesa-2", { id: "mesa-2", ownerId: 2, ownerName: "bia", closed: false }],
  ["mesa-3", { id: "mesa-3", ownerId: null, ownerName: null, closed: false }],
]);
let next = 0;
const agent = (ownerId: number, label: string, extra: Partial<AgentInfo> = {}): AgentInfo => ({
  id: `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`,
  ownerId,
  ownerName: "x",
  label,
  status: "idle",
  connected: true,
  ownerAway: false,
  ...extra,
});

describe("liftClear", () => {
  const box = (left: number, top: number, width = 30, height = 10) => ({ left, top, right: left + width, bottom: top + height });
  const badge = box(10, 40);

  it("sem nada por baixo, ou só encostando, fica no lugar", () => {
    expect(liftClear(badge, [])).toEqual(badge);
    expect(liftClear(badge, [box(10, 30), box(40, 40), box(60, 40)])).toEqual(badge);
  });

  it("sobe para cima do que cobriria, e do que houver em cima dele", () => {
    const name = box(0, 35);
    expect(liftClear(badge, [name])).toEqual(box(10, 25));
    // O post-it, em qualquer ordem.
    expect(liftClear(badge, [box(0, 12, 30, 20), name])).toEqual(box(10, 2));
  });
});

describe("plateStack", () => {
  it("a placa \"fechada\" fica acima do nome, e não sobre o que está na mesa; o recado sobe para cima dela (#156)", () => {
    const open = plateStack(null);
    const closed = plateStack(11);
    expect(open.top).toBeLessThan(0);
    // A base da placa encosta no alto do nome, e o alto da pilha é o da placa.
    expect(closed.sign).toBe(open.top);
    expect(closed.top).toBe(open.top - 11);
  });
});

describe("layoutDesks", () => {
  it("põe os robôs nas posições da mesa do dono, na ordem do rótulo, e o resto vira +N", () => {
    const agents = [agent(1, "e"), agent(1, "b"), agent(1, "d"), agent(1, "a"), agent(1, "c"), agent(2, "site"), agent(3, "sem-mesa")];
    const [one, two, three] = layoutDesks(map, desks, agents);
    expect(one!.robots.map((robot) => [robot.agent.label, robot.at])).toEqual([
      ["a", { x: 40, y: 8 }],
      ["b", { x: 56, y: 8 }],
      ["c", { x: 56, y: 24 }],
    ]);
    expect(one!.extra).toBe(2);
    expect(one!.ownerName).toBe("ana");
    expect(one!.plate).toEqual({ x: 48, y: -2 });
    expect(one!.extraAt).toEqual({ x: 76, y: 20 });
    expect(two!.robots.map((robot) => robot.agent.label)).toEqual(["site"]);
    expect(two!.extra).toBe(0);
    expect(three).toMatchObject({ deskId: "mesa-3", ownerName: null, robots: [], extra: 0 });
    const shown = layoutDesks(map, desks, agents).flatMap((view) => view.robots.map((robot) => robot.agent.label));
    expect(shown).not.toContain("sem-mesa");
  });

  it("mesa fechada continua mostrando os robôs e ganha a placa", () => {
    const closed = new Map(desks).set("mesa-2", { id: "mesa-2", ownerId: 2, ownerName: "bia", closed: true });
    const [one, two] = layoutDesks(map, closed, [agent(2, "site")]);
    expect(one!.closed).toBe(false);
    expect(two!.closed).toBe(true);
    expect(two!.robots.map((robot) => robot.agent.label)).toEqual(["site"]);
  });

  it("mesa sem posições mostra tudo como +N no meio da zona", () => {
    const owned = new Map(desks).set("mesa-3", { id: "mesa-3", ownerId: 4, ownerName: "caio", closed: false });
    const view = layoutDesks(map, owned, [agent(4, "x")])[2]!;
    expect(view.robots).toEqual([]);
    expect(view.extra).toBe(1);
    expect(view.extraAt).toEqual({ x: 272, y: 32 });
  });
});

describe("robotLook", () => {
  it("esmaece quando a ponte caiu ou o dono saiu, e a cor do ponto segue o status", () => {
    expect(robotLook(agent(1, "a", { status: "working" }))).toMatchObject({ alpha: 1, dot: 0x38d973, note: null });
    expect(robotLook(agent(1, "a"))).toMatchObject({ alpha: 1, dot: 0x9aa3b2, note: null });
    expect(robotLook(agent(1, "a", { ownerAway: true }))).toMatchObject({ alpha: 0.5, dot: 0x9aa3b2, note: "dono ausente" });
    expect(robotLook(agent(1, "a", { connected: false, ownerAway: true }))).toMatchObject({ alpha: 0.5, dot: 0xf4b41b, note: "reconectando" });
  });

  it("as etiquetas do robô seguem o idioma (#39)", () => {
    setLang("en");
    try {
      expect(robotLook(agent(1, "a", { connected: false })).note).toBe("reconnecting");
      expect(robotLook(agent(1, "a", { ownerAway: true })).note).toBe("owner away");
    } finally {
      setLang("pt-BR");
    }
  });
});

describe("robotLook: o aviso do agente (#72)", () => {
  it("com aviso, o robô ganha o \"!\" e diz o motivo, sem depender da notificação do sistema (#9); sem aviso, nada", () => {
    expect(robotLook(agent(1, "a", { status: "working" }), "waiting")).toMatchObject({ alert: true, note: "esperando você" });
    expect(robotLook(agent(1, "a"), "done")).toMatchObject({ alert: true, note: "terminou" });
    expect(robotLook(agent(1, "a", { connected: false }), "waiting").note).toBe("reconectando");
    expect(robotLook(agent(1, "a", { status: "working" }))).toMatchObject({ alert: false, note: null });
  });
});
