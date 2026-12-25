import { describe, expect, it } from "vitest";
import { canShareAt, ClientToServer, encodeScreen, parseScreen, samePlace, SCREEN, SCREEN_MAX_MESSAGE, screenBitrate, screenPlaceAt, type DeskSpot, type MapRoom } from "../src/index.js";

const desk = (id: string, x: number): DeskSpot => ({ id, zone: { x, y: 144, width: 120, height: 88 }, slots: [] });
const rooms: MapRoom[] = [{ id: "reuniao", name: "Sala", zone: { x: 576, y: 320, width: 224, height: 256 } }];
/** mesa-1 e mesa-2 se encostam e têm dono (1 e 2); a mesa-3 é livre. */
const map = { rooms, desks: [desk("mesa-1", 36), desk("mesa-2", 156), desk("mesa-3", 276)] };
const desks = new Map([
  ["mesa-1", { ownerId: 1, closed: false }],
  ["mesa-2", { ownerId: 2, closed: true }],
  ["mesa-3", { ownerId: null, closed: false }],
]);
const at = (x: number, y: number) => screenPlaceAt(map, desks, { x, y });

describe("onde dá para compartilhar a tela (#118)", () => {
  it("só na sala e em mesa com dono; na divisa, uma mesa só", () => {
    expect(at(600, 400)).toEqual({ kind: "room", id: "reuniao" });
    expect(at(72, 198)).toEqual({ kind: "desk", id: "mesa-1" });
    expect(at(192, 198)).toEqual({ kind: "desk", id: "mesa-2" });
    expect(at(156, 198)).toEqual({ kind: "desk", id: "mesa-2" });
    expect(at(312, 198)).toBeNull();
    expect(at(72, 233)).toBeNull();
  });

  it("na sala, qualquer pessoa; na mesa, só o dono", () => {
    expect(canShareAt({ kind: "room", id: "reuniao" }, desks, 9)).toBe(true);
    expect(canShareAt({ kind: "desk", id: "mesa-1" }, desks, 1)).toBe(true);
    expect(canShareAt({ kind: "desk", id: "mesa-1" }, desks, 2)).toBe(false);
    expect(canShareAt({ kind: "desk", id: "mesa-3" }, desks, 1)).toBe(false);
    expect(canShareAt(null, desks, 1)).toBe(false);
  });

  it("samePlace: a sala e a mesa de mesmo nome são lugares diferentes, e lugar nenhum não é igual a nada", () => {
    expect(samePlace({ kind: "room", id: "a" }, { kind: "room", id: "a" })).toBe(true);
    expect(samePlace({ kind: "room", id: "a" }, { kind: "desk", id: "a" })).toBe(false);
    expect(samePlace(null, null)).toBe(false);
  });
});

describe("screenBitrate (#118)", () => {
  it("divide a internet de quem hospeda, com teto e piso por pessoa", () => {
    expect([0, 1, 6, 12, 100].map(screenBitrate)).toEqual([2_000_000, 2_000_000, 2_000_000, 1_000_000, 300_000]);
  });
});

describe("a miniatura da tela (#118)", () => {
  const accepts = (image: string) => ClientToServer.safeParse({ type: "screenPreview", id: 1, image }).success;

  it("só um JPEG pequeno, dentro da própria mensagem", () => {
    expect(accepts("data:image/jpeg;base64,/9j/4AAQ+w==")).toBe(true);
    for (const image of ["", "https://exemplo.com/a.jpg", "data:image/svg+xml;base64,AAAA", "data:image/jpeg;base64,AA\"onload", `data:image/jpeg;base64,${"A".repeat(SCREEN.previewMaxChars)}`]) expect(accepts(image), image.slice(0, 40)).toBe(false);
  });
});

describe("pacotes da tela (#118)", () => {
  const packet = { id: 4_000_000_000, key: true, timeMs: 123_456, data: new Uint8Array([7, 8, 9]) };

  it("vão e voltam, também de dentro de um buffer maior", () => {
    const bytes = encodeScreen(packet);
    const padded = new Uint8Array(bytes.length + 5);
    padded.set(bytes, 5);
    expect(parseScreen(padded.subarray(5))).toEqual(packet);
    expect(parseScreen(encodeScreen({ ...packet, key: false }))?.key).toBe(false);
  });

  it("vazio, cortado, sem número ou grande demais não vale", () => {
    expect(parseScreen(new Uint8Array(0))).toBeNull();
    expect(parseScreen(encodeScreen({ ...packet, data: new Uint8Array(0) }))).toBeNull();
    expect(parseScreen(encodeScreen({ ...packet, id: 0 }))).toBeNull();
    expect(parseScreen(encodeScreen({ ...packet, data: new Uint8Array(SCREEN.maxPacketBytes) }))).not.toBeNull();
    expect(parseScreen(new Uint8Array(SCREEN_MAX_MESSAGE + 1).fill(1))).toBeNull();
    expect(parseScreen(new Uint8Array(20).fill(3))).toBeNull();
  });

  it("o som vai marcado, e com um teto bem menor", () => {
    const sound = { ...packet, key: false, sound: true as const };
    expect(parseScreen(encodeScreen(sound))).toEqual(sound);
    expect(parseScreen(encodeScreen(packet))).not.toHaveProperty("sound");
    expect(parseScreen(encodeScreen({ ...sound, data: new Uint8Array(SCREEN.soundMaxBytes) }))).not.toBeNull();
    expect(parseScreen(encodeScreen({ ...sound, data: new Uint8Array(SCREEN.soundMaxBytes + 1) }))).toBeNull();
  });
});
