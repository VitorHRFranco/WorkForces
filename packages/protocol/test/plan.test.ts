import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pieceImage } from "../src/decor.js";
import { DOOR_FOOT, inZone, parseOfficeMap, roomAt, type Rect } from "../src/map.js";
import {
  NEW_DESIGN,
  OFFICE_FLOORS,
  OFFICE_LOOKS,
  OFFICE_PLANS,
  OfficeDesign,
  PLAN_DESKS,
  PLAN_SIZE,
  TODAY_DESIGN,
  designFile,
  floorToLay,
  lookFloor,
  mapMark,
  sameDesign,
  withFloor,
  type OfficeLook,
  type OfficePlan,
} from "../src/plan.js";
import { propDef } from "../src/props.js";

// JSON do Tiled, mexido à vontade nos testes.
type Json = any;

const MAPS = new URL("../../../assets/map/", import.meta.url);
const read = (file: string): Json => JSON.parse(readFileSync(new URL(file, MAPS), "utf8"));
const load = (plan: OfficePlan, look: OfficeLook) => read(designFile({ plan, look, floor: null }));
const property = (json: Json, name: string) => JSON.parse(json.properties.find((item: Json) => item.name === name).value);
const floorLayer = (json: Json): number[] => json.layers.find((layer: Json) => layer.name === "floor").data;

describe("os mapas das plantas (#126)", () => {
  it("há um mapa para cada planta em cada visual, e a Clássica no Acolhedor é o de sempre", () => {
    expect(designFile(TODAY_DESIGN)).toBe("office.tmj");
    expect(designFile(NEW_DESIGN)).toBe("classic-corporate.tmj");
    const files = OFFICE_PLANS.flatMap((plan) => OFFICE_LOOKS.map((look) => designFile({ plan, look, floor: null })));
    expect(readdirSync(MAPS).filter((file) => file.endsWith(".tmj")).sort()).toEqual(files.sort());
  });

  it.each(OFFICE_PLANS.flatMap((plan) => OFFICE_LOOKS.map((look) => [plan, look] as const)))("%s em %s: mesas, sala de reunião, entrada e móveis no lugar", (plan, look) => {
    const map = parseOfficeMap(load(plan, look));
    expect({ cols: map.cols, rows: map.rows }).toEqual(PLAN_SIZE[plan]);
    expect(map.desks.map((desk) => desk.id)).toEqual(Array.from({ length: PLAN_DESKS[plan] }, (_, i) => `mesa-${i + 1}`));
    for (const desk of map.desks) {
      expect(desk.slots.filter((slot) => inZone(desk.zone, slot)), desk.id).toHaveLength(3);
      expect(map.seats.filter((seat) => inZone(desk.zone, seat)), desk.id).toHaveLength(1);
    }
    expect(map.rooms.map((room) => room.id)).toEqual(["reuniao"]);
    expect(map.doors.filter((door) => door.room === "reuniao")).toHaveLength(1);
    expect(map.boards.map((board) => board.room)).toEqual(["reuniao"]);
    expect(map.seats.filter((seat) => roomAt(map, seat) === "reuniao")).toHaveLength(8);
    expect(map.desks.some((desk) => inZone(desk.zone, map.spawn)) || roomAt(map, map.spawn) !== null).toBe(false);
    expect(map.props.filter((prop) => propDef(prop.sprite) === null)).toEqual([]);
    expect(map.doorStyle).toBe({ corporate: "glass-light", studio: "glass-dark", cozy: "wood" }[look]);
  });

  it("duas escolhas são a mesma quando dão o mesmo mapa: o piso do visual, escolhido à mão, não muda nada", () => {
    const rooms = { plan: "rooms", look: "studio", floor: null } as const;
    expect(sameDesign(rooms, { ...rooms, floor: "concrete" })).toBe(true);
    for (const other of [{ ...rooms, floor: "wood" }, { ...rooms, look: "cozy" }, { ...rooms, plan: "open" }] as const) expect(sameDesign(rooms, other)).toBe(false);
  });

  it.each(OFFICE_PLANS)("%s: o visual não tira mesas, salas, portas nem a entrada do lugar", (plan) => {
    const [first, ...others] = OFFICE_LOOKS.map((look) => {
      const { desks, rooms, doors, boards, spawn } = parseOfficeMap(load(plan, look));
      return { desks, rooms, doors, boards, spawn };
    });
    for (const other of others) expect(other).toEqual(first);
  });
});

describe("o piso (#126)", () => {
  it.each(OFFICE_PLANS.flatMap((plan) => OFFICE_LOOKS.map((look) => [plan, look] as const)))("%s em %s: o escolhido cobre a área das mesas, e só ela", (plan, look) => {
    const json = load(plan, look);
    const before = structuredClone(json);
    const cols: number = json.width;
    const main = (property(json, "mainArea") as number[][]).flatMap(([x0, y0, w, h]) => Array.from({ length: w! * h! }, (_, i) => (y0! + Math.floor(i / w!)) * cols + x0! + (i % w!)));
    expect(new Set(main).size).toBe(main.length);
    // Toda mesa fica inteira na área em que o piso muda.
    for (const { zone } of parseOfficeMap(json).desks) {
      for (const [x, y] of [[zone.x, zone.y], [zone.x + zone.width - 1, zone.y + zone.height - 1]]) expect(main).toContain(Math.floor(y! / 32) * cols + Math.floor(x! / 32));
    }
    for (const floor of OFFICE_FLOORS) {
      const first: number = property(json, "floors")[floor];
      const laid = floorLayer(withFloor(json, floor));
      const inside = new Set(main);
      laid.forEach((gid, i) => {
        if (inside.has(i)) expect(gid).toBe(first + (Math.floor(i / cols) % 6) * 2 + ((i % cols) % 2));
        else expect(gid).toBe(floorLayer(json)[i]);
      });
    }
    expect(json).toEqual(before); // o mapa lido não muda
  });

  it.each(OFFICE_PLANS.flatMap((plan) => OFFICE_LOOKS.map((look) => [plan, look] as const)))("%s em %s: o das mesas só encosta em outro numa parede, numa porta ou numa soleira", (plan, look) => {
    const json = load(plan, look);
    const map = parseOfficeMap(json);
    const main = new Set((property(json, "mainArea") as number[][]).flatMap(([x0, y0, w, h]) => Array.from({ length: w! * h! }, (_, i) => `${x0! + (i % w!)},${y0! + Math.floor(i / w!)}`)));
    const walls = new Set(map.walls.map(({ x, y }) => `${x / 32},${y / 32}`));
    const marks = [
      ...map.doors.map(({ zone }) => ({ ...zone, height: DOOR_FOOT })),
      ...map.props.filter(({ sprite }) => sprite === "threshold").map(pieceImage),
    ];
    const loose: string[] = [];
    for (let y = 1; y < map.rows - 1; y++) {
      for (let x = 1; x < map.cols - 1; x++) {
        for (const [nx, ny] of [[x + 1, y], [x, y + 1]] as const) {
          if (walls.has(`${x},${y}`) || walls.has(`${nx},${ny}`) || main.has(`${x},${y}`) === main.has(`${nx},${ny}`)) continue;
          const edge = { x: (x + nx + 1) * 16, y: (y + ny + 1) * 16 };
          if (!marks.some((mark) => inZone(mark, edge))) loose.push(`${x},${y} com ${nx},${ny}`);
        }
      }
    }
    expect(loose).toEqual([]);
  });

  it.each(OFFICE_PLANS.flatMap((plan) => OFFICE_LOOKS.map((look) => [plan, look] as const)))("%s em %s: as cadeiras encostam na mesa de reunião, e o que é de parede ou de canto não fica solto no meio", (plan, look) => {
    const map = parseOfficeMap(load(plan, look));
    const touches = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const byWall = (area: Rect) => map.walls.some((wall) => touches(area, wall));
    const around = ({ x, y, width, height }: Rect, px: number): Rect => ({ x: x - px, y: y - px, width: width + 2 * px, height: height + 2 * px });

    const table = pieceImage(map.props.find(({ sprite }) => /^(board|meeting)-table/.test(sprite))!);
    const chairs = map.props.filter((prop) => /^chair-/.test(prop.sprite) && roomAt(map, prop) === "reuniao").map(pieceImage);
    expect(chairs).toHaveLength(8);
    // Os 17 px de baixo do desenho da mesa são os pés e a sombra: a cadeira encosta no tampo.
    const top = around({ ...table, height: table.height - 17 }, 1);
    expect(chairs.filter((chair) => !touches(chair, top))).toEqual([]);

    const loose = map.props.filter((piece) => {
      const image = pieceImage(piece);
      // As costas dos sofás, da copa e das máquinas ficam na parede; plantas, luminárias e arquivos, perto de uma.
      if (/^(sofa|kitchen|fridge|vending|copier|bookcase|water-cooler)/.test(piece.sprite)) {
        const [dx, dy] = piece.sprite.endsWith("-left") ? [16, 0] : piece.sprite.endsWith("-right") ? [-16, 0] : piece.sprite.endsWith("-back") ? [0, 16] : [0, -16];
        return !byWall({ ...image, x: image.x + dx!, y: image.y + dy! });
      }
      return /^(plant|tree|fern|floor-lamp|lamp|filing)/.test(piece.sprite) && !byWall(around(image, 24));
    });
    expect(loose.map(({ sprite, x, y }) => `${sprite} em ${x},${y}`)).toEqual([]);
    // Na copa, tudo na mesma linha; a geladeira e o bebedouro, de frente (no atlas, o nome sem lado é o de lado).
    const pantry = map.props.filter(({ sprite }) => /^(kitchen-(white|dark)|fridge(-front)?|vending(-navy)?)$/.test(sprite));
    expect(new Set(pantry.map(({ y }) => y)).size).toBeLessThanOrEqual(1);
    expect(map.props.filter(({ sprite }) => /^(fridge|water-cooler)$/.test(sprite))).toEqual([]);
  });

  it.each(OFFICE_LOOKS)("open em %s: o vão da porta da sala tem o piso do lounge, porque o salão não chega ali", (look) => {
    const json = load("open", look);
    const main = property(json, "mainArea") as number[][];
    const { x, width, y } = parseOfficeMap(json).doors[0]!.zone;
    const under = [y + 32, y + 64].flatMap((py) => [x, x + width - 32].map((px) => ({ x: px / 32, y: py / 32 })));
    expect(under.filter((cell) => main.some(([x0, y0, w, h]) => cell.x >= x0! && cell.x < x0! + w! && cell.y >= y0! && cell.y < y0! + h!))).toEqual([]);
  });

  it("sem piso escolhido, ou num mapa próprio, o mapa é o mesmo", () => {
    const json = load("open", "studio");
    expect(withFloor(json, null)).toBe(json);
    const own = load("open", "studio");
    delete own.properties;
    expect(withFloor(own, "wood")).toBe(own);
    for (const properties of ["nada", [{ name: "mainArea", value: "{" }, { name: "floors", value: "[]" }], [{ name: "mainArea", value: "[[1,2]]" }, { name: "floors", value: '{"wood":83}' }]]) {
      const odd = { ...json, properties };
      expect(withFloor(odd, "wood")).toBe(odd);
    }
    expect(withFloor("nada", "wood")).toBe("nada");
  });

  it("escolher o piso com que o visual já começa deixa o mapa como ele é", () => {
    for (const plan of OFFICE_PLANS) {
      for (const look of OFFICE_LOOKS) {
        const floor = lookFloor(plan, look);
        expect(floorToLay({ plan, look, floor: null })).toBeNull();
        if (floor !== null) expect(floorToLay({ plan, look, floor })).toBeNull();
        if (floor !== null && look !== "cozy") expect(withFloor(load(plan, look), floor)).toEqual(load(plan, look));
      }
    }
    expect(floorToLay({ plan: "open", look: "studio", floor: "wood" })).toBe("wood");
    // Nas Salas do Acolhedor cada sala tem uma cor: nenhum dos cinco é o de partida.
    expect(lookFloor("rooms", "cozy")).toBeNull();
    expect(floorToLay({ plan: "rooms", look: "cozy", floor: "wood" })).toBe("wood");
  });
});

describe("a marca do mapa (#126)", () => {
  it("é a mesma no servidor e na página, e muda com o piso ou a planta", () => {
    const json = load("rooms", "corporate");
    expect(mapMark(json)).toMatch(/^[0-9a-f]{8}$/);
    expect(mapMark(JSON.parse(JSON.stringify(json, null, 2)))).toBe(mapMark(json));
    const marks = [json, withFloor(json, "wood"), withFloor(json, "carpet-blue"), load("rooms", "studio"), load("classic", "corporate")].map(mapMark);
    expect(new Set(marks).size).toBe(marks.length);
  });
});

describe("OfficeDesign", () => {
  it("recusa o que não existe", () => {
    expect(OfficeDesign.safeParse(NEW_DESIGN).success).toBe(true);
    expect(OfficeDesign.safeParse({ ...NEW_DESIGN, plan: "castle" }).success).toBe(false);
    expect(OfficeDesign.safeParse({ ...NEW_DESIGN, floor: "lava" }).success).toBe(false);
  });
});
