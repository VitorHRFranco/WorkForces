import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MapError, deskAt, inZone, parseOfficeMap, roomAt } from "../src/map.js";

// JSON do Tiled, mexido à vontade nos testes.
type Json = any;

const officeJson = (): Json => JSON.parse(readFileSync(new URL("../../../assets/map/office.tmj", import.meta.url), "utf8"));
const objectsOf = (map: Json): Json[] => map.layers.find((layer: Json) => layer.type === "objectgroup").objects;

function broken(change: (map: Json) => void): Json {
  const map = officeJson();
  change(map);
  return map;
}

const expectMapError = (raw: unknown, message: RegExp) => {
  expect(() => parseOfficeMap(raw)).toThrow(MapError);
  expect(() => parseOfficeMap(raw)).toThrow(message);
};

const seatObject = (dir: unknown, x = 72) => ({ id: 900, name: "", type: "seat", point: true, x, y: 100, width: 0, height: 0, properties: [{ name: "dir", type: "string", value: dir }] });
const propObject = (sprite: unknown, x = 80) => ({ id: 901, name: "", type: "prop", point: true, x, y: 90, width: 0, height: 0, properties: [{ name: "sprite", type: "string", value: sprite }] });

describe("parseOfficeMap", () => {
  it("lê o mapa do repositório: 8 mesas com 3 posições de robô, entrada, assentos, móveis e um tileset embutido", () => {
    const map = parseOfficeMap(officeJson());
    expect(map).toMatchObject({ tileSize: 32, cols: 34, rows: 15, widthPx: 1088, heightPx: 480, backgroundColor: "#2e2a3a", tilesetImage: "office.png" });
    expect(map.spawn).toEqual({ x: 288, y: 284 });
    expect(map.desks.map((desk) => desk.id)).toEqual(["mesa-1", "mesa-2", "mesa-3", "mesa-4", "mesa-5", "mesa-6", "mesa-7", "mesa-8"]);
    expect(map.desks[0]).toEqual({
      id: "mesa-1",
      zone: { x: 36, y: 144, width: 120, height: 88 },
      slots: [
        { x: 118, y: 186 },
        { x: 142, y: 200 },
        { x: 118, y: 216 },
      ],
    });
    expect(map.desks.every((desk) => desk.slots.length === 3)).toBe(true);
    expect(map.seats).toHaveLength(20);
    expect(map.seats[0]).toEqual({ x: 72, y: 198, dir: "up" });
    expect(map.props).toHaveLength(50);
    expect(map.props[0]).toEqual({ x: 72, y: 179, sprite: "desk-wood" });
  });

  it("as paredes são os blocos das camadas que barram a passagem", () => {
    const map = parseOfficeMap(officeJson());
    const solid = officeJson().layers.find((layer: Json) => layer.name === "walls").data.filter((tile: number) => tile !== 0).length;
    expect(map.walls).toHaveLength(solid);
    expect(map.walls[0]).toEqual({ x: 0, y: 0, width: 32, height: 32 });
    expect(parseOfficeMap(broken((tiled) => delete tiled.layers.find((layer: Json) => layer.name === "walls").properties)).walls).toEqual([]);
  });

  it("acha a mesa pela posição e aceita folga nas bordas", () => {
    const map = parseOfficeMap(officeJson());
    expect(deskAt(map, { x: 100, y: 200 })?.id).toBe("mesa-1");
    expect(deskAt(map, { x: 200, y: 200 })?.id).toBe("mesa-2");
    expect(deskAt(map, map.spawn)).toBeNull();
    const zone = { x: 0, y: 0, width: 32, height: 32 };
    expect(inZone(zone, { x: 40, y: 10 })).toBe(false);
    expect(inZone(zone, { x: 40, y: 10 }, 16)).toBe(true);
    expect(inZone(zone, { x: 49, y: 10 }, 16)).toBe(false);
  });

  it("lê assentos e móveis, na ordem do mapa", () => {
    const map = parseOfficeMap(broken((tiled) => objectsOf(tiled).push(seatObject("up"), propObject("desk-wood"))));
    expect(map.seats.at(-1)).toEqual({ x: 72, y: 100, dir: "up" });
    expect(map.props.at(-1)).toEqual({ x: 80, y: 90, sprite: "desk-wood" });
  });

  it("arredonda o assento para pixels inteiros, como as posições que os clientes enviam", () => {
    const map = parseOfficeMap(broken((tiled) => objectsOf(tiled).push({ ...seatObject("up", 72.4), y: 99.6 })));
    expect(map.seats.at(-1)).toEqual({ x: 72, y: 100, dir: "up" });
  });

  it("recusa o que o escritório não sabe usar, dizendo o motivo", () => {
    expectMapError("x", /format/);
    expectMapError("{", /format/);
    expectMapError(broken((map) => (map.tilesets = [{ firstgid: 1, source: "kenney.tsx" }])), /external tilesets/);
    expectMapError(broken((map) => map.tilesets.push({ ...map.tilesets[0], firstgid: 2000, name: "outro" })), /one tileset/);
    expectMapError(broken((map) => (map.tilesets[0].image = "../segredo.png")), /image/);
    expectMapError(broken((map) => (map.layers[0].data = [1, 2, 3])), /layer floor/);
    expectMapError(broken((map) => (objectsOf(map)[1].name = "")), /desk with invalid name/);
    expectMapError(broken((map) => (objectsOf(map)[2].name = "mesa-1")), /duplicate desk: mesa-1/);
    expectMapError(broken((map) => (objectsOf(map)[1].x = 5000)), /mesa-1 outside the map/);
    expectMapError(broken((map) => (objectsOf(map)[9].properties[0].value = "mesa-99")), /mesa-99/);
    expectMapError(broken((map) => objectsOf(map).push({ ...objectsOf(map)[9], id: 999 })), /more than 3/);
    expectMapError(broken((map) => objectsOf(map).splice(0, 1)), /entrance/);
    expectMapError(broken((map) => (map.infinite = true)), /infinite/);
    expectMapError(broken((map) => objectsOf(map).push(seatObject("sideways"))), /seat with invalid direction: sideways/);
    expectMapError(broken((map) => objectsOf(map).push(seatObject("up", -1))), /seat outside the map/);
    expectMapError(broken((map) => objectsOf(map).push(propObject("../segredo"))), /prop with invalid sprite: \.\.\/segredo/);
    expectMapError(broken((map) => objectsOf(map).push(propObject("desk-wood", 99_999))), /prop desk-wood outside the map/);
  });
});

describe("salas (#78)", () => {
  const roomObject = (width = 224) => ({ id: 950, name: "reuniao", type: "room", x: 576, y: 64, width, height: 256 });

  it("o mapa padrão tem a sala de reunião, com os 8 assentos de reunião dentro", () => {
    const map = parseOfficeMap(officeJson());
    expect(map.rooms).toEqual([{ id: "reuniao", name: "Sala de reunião", zone: { x: 800, y: 0, width: 256, height: 384 } }]);
    const room = map.rooms[0]!.zone;
    expect(map.seats.filter((seat) => inZone(room, seat))).toHaveLength(8);
  });

  it("roomAt: dentro da sala dá o id; no corredor ou colado na parede de fora, null (sem folga)", () => {
    const map = parseOfficeMap(officeJson());
    expect(roomAt(map, { x: 900, y: 260 })).toBe("reuniao");
    expect(roomAt(map, { x: 900, y: 430 })).toBeNull();
    expect(roomAt(map, { x: 799, y: 260 })).toBeNull();
  });

  it("as portas do mapa: a do lounge e a da sala de reunião, as duas para o corredor (#121)", () => {
    const map = parseOfficeMap(officeJson());
    expect(map.doors).toEqual([
      { id: "porta-lounge", zone: { x: 704, y: 288, width: 64, height: 32 }, room: null },
      { id: "porta-reuniao", zone: { x: 960, y: 288, width: 64, height: 32 }, room: "reuniao" },
    ]);
    expect(map.doors.map(({ zone }) => roomAt(map, { x: zone.x + 32, y: zone.y + 97 }))).toEqual([null, null]);
  });

  it("porta inválida ou repetida é ignorada, e a de uma sala que não existe não é de nenhuma (#121)", () => {
    const door = (over: Json = {}) => ({ id: 960, name: "p", type: "door", x: 0, y: 0, width: 32, height: 64, ...over });
    const data = officeJson();
    for (const layer of data.layers) {
      if (layer.type !== "objectgroup") continue;
      layer.objects = layer.objects.filter((o: Json) => (o.type || o.class) !== "door");
      layer.objects.push(door({ width: 0 }), door({ name: "Porta!" }), door({ x: 1086 }), door({ properties: [{ name: "room", value: "nada" }] }), door());
    }
    expect(parseOfficeMap(data).doors).toEqual([{ id: "p", zone: { x: 0, y: 0, width: 32, height: 64 }, room: null }]);
  });

  it("o tipo das portas vem do mapa; sem ele, ou com um que não existe, são de madeira (#126)", () => {
    const style = (properties: unknown) => parseOfficeMap({ ...officeJson(), properties }).doorStyle;
    expect(style([{ name: "doors", type: "string", value: "glass-dark" }])).toBe("glass-dark");
    expect(style([{ name: "doors", type: "string", value: "papel" }])).toBe("wood");
    expect(style([])).toBe("wood");
    expect(style(undefined)).toBe("wood");
  });

  it("mapa sem room não tem salas", () => {
    const map = parseOfficeMap(broken((raw) => {
      const layer = raw.layers.find((l: Json) => l.type === "objectgroup");
      layer.objects = layer.objects.filter((o: Json) => (o.type || o.class) !== "room");
    }));
    expect(map.rooms).toEqual([]);
  });

  it("room sem retângulo válido, sem nome válido, fora do mapa ou repetido é ignorado", () => {
    const map = parseOfficeMap(broken((raw) => {
      const layer = raw.layers.find((l: Json) => l.type === "objectgroup");
      layer.objects = layer.objects.filter((o: Json) => (o.type || o.class) !== "room");
      layer.objects.push(roomObject(0), { ...roomObject(), id: 951, name: "Sala!" }, { ...roomObject(), id: 952, name: "fora", x: 1080 }, { ...roomObject(), id: 953, name: "ok" }, { ...roomObject(), id: 954, name: "ok" });
    }));
    expect(map.rooms.map((room) => room.id)).toEqual(["ok"]);
    expect(map.rooms[0]!.name).toBe("ok");
  });

  it("quadros brancos no mapa (#119): mapa sem board continua válido; inválido ou de sala desconhecida é ignorado; válido entra na lista", () => {
    // Os mapas de antes, sem nenhum objeto board, continuam válidos.
    const withoutBoards = (raw: Json) => {
      const layer = raw.layers.find((l: Json) => l.type === "objectgroup");
      layer.objects = layer.objects.filter((o: Json) => o.type !== "board");
      return layer;
    };
    expect(parseOfficeMap(broken(withoutBoards)).boards).toEqual([]);

    const board = (over: Json = {}) => ({
      id: 970,
      name: "quadro-reuniao",
      type: "board",
      x: 985,
      y: 20,
      width: 60,
      height: 36,
      properties: [{ name: "room", value: "reuniao" }],
      ...over,
    });
    const map = parseOfficeMap(
      broken((raw) => {
        withoutBoards(raw).objects.push(
          board({ id: 971, name: "sem-sala", properties: [] }),
          board({ id: 972, name: "sala-desconhecida", properties: [{ name: "room", value: "nao-existe" }] }),
          board({ id: 973, name: "Quadro!" }),
          board({ id: 974, name: "sem-largura", width: 0 }),
          board({ id: 975, name: "fora-mapa", x: 1080 }),
          board({ id: 976 }),
          board({ id: 977 }), // nome repetido: ignorado
        );
      }),
    );
    expect(map.boards).toEqual([{ id: "quadro-reuniao", zone: { x: 985, y: 20, width: 60, height: 36 }, room: "reuniao" }]);
  });
});

