import { DECOR_ITEMS, MAX_DECOR, checkDecor, decorContext, isMusicPiece, loosePieces, musicPieceOf, pieceImage, propDef, type DecorPiece } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { Draft } from "../src/decor/draft";
import { OFFICE } from "./fixtures/maps";

/** Sem o aparelho de som, que entra sozinho em todo rascunho: os testes dele estão no fim. */
const map = { ...OFFICE.map, props: OFFICE.map.props.filter(({ sprite }) => !isMusicPiece(sprite)) };
/** O meio do corredor: chão livre à volta. */
const SPOT = { x: 440, y: 288 };
const DOOR = map.doors[0]!.zone;
const BIN: DecorPiece = { sprite: "bin", ...SPOT };
const draft = (pieces: DecorPiece[] | null = [], rev = 0) => new Draft(map, { rev, pieces });
const solid = () => true;
/** Escolhe na bandeja e clica no mapa. */
const put = (d: Draft, sprite: string, at = SPOT) => {
  d.take(sprite, at);
  return d.drop();
};

describe("o rascunho de quem decora (#127)", () => {
  it("a peça da bandeja vai na mão, de 8 em 8 px, e só fica no escritório ao soltar", () => {
    const d = draft();
    d.take("bin", { x: 437, y: 290 });
    expect(d.held).toEqual({ piece: BIN, slot: null, problem: null, following: true });
    expect(d.pieces).toEqual([]);
    d.moveTo({ x: 443, y: 300 });
    expect(d.held!.piece).toEqual({ sprite: "bin", x: 440, y: 304 });
    expect(d.drop()).toBe(true);
    expect(d.pieces).toEqual([{ sprite: "bin", x: 440, y: 304 }]);
    // Fica escolhida, com a barra ao lado, e parada.
    expect(d.held).toMatchObject({ slot: 0, following: false });
    expect(d.changed).toBe(true);
  });

  it("onde não pode, a peça nova continua na mão com o motivo, e soltar não a coloca", () => {
    const d = draft();
    d.take("bin", { x: DOOR.x + 32, y: DOOR.y + 40 });
    expect(d.held!.problem).toBe("door");
    expect(d.drop()).toBe(false);
    expect(d.held!.following).toBe(true);
    expect(d.pieces).toEqual([]);
    expect(d.ready).toBe(false);
    d.release();
    expect(d.held).toBeNull();
    expect(d.changed).toBe(false);
  });

  it("uma que já estava lá, arrastada para onde não pode, espera ali; soltar a escolha a devolve ao lugar", () => {
    const d = draft([BIN]);
    d.pick(0);
    expect(d.held).toMatchObject({ slot: 0, following: false });
    expect(d.shown).toEqual([]);
    d.moveTo({ x: DOOR.x + 32, y: DOOR.y + 40 });
    expect(d.held!.following).toBe(true);
    expect(d.drop()).toBe(false);
    expect(d.held).toMatchObject({ problem: "door", following: false });
    expect(d.pieces).toEqual([BIN]);
    expect(d.ready).toBe(false);
    d.release();
    expect(d.shown).toEqual([BIN]);
    expect(d.changed).toBe(false);
  });

  it("uma peça de fábrica fora da grade não pula ao ser pega nem ao ser movida", () => {
    const odd = { sprite: "bin", x: 443, y: 291 };
    const d = draft([odd]);
    d.pick(0);
    d.moveTo({ x: 444, y: 292 });
    d.drop();
    expect(d.pieces).toEqual([odd]);
    expect(d.changed).toBe(false);
    d.moveTo({ x: 452, y: 291 });
    d.drop();
    expect(d.pieces).toEqual([{ sprite: "bin", x: 451, y: 291 }]);
  });

  it("gira, troca a cor e tira a peça escolhida; desfazer volta um passo de cada vez, e refazer avança", () => {
    const d = draft();
    put(d, "armchair-blue-front");
    d.turn();
    const side = d.held!.piece.sprite;
    expect(side).toMatch(/^armchair-blue-(left|right|back)$/);
    d.recolor("white");
    expect(d.held!.piece.sprite).toBe(side.replace("blue", "white"));
    d.remove();
    expect([d.pieces, d.held]).toEqual([[], null]);
    const steps: string[] = [];
    while (d.canUndo) {
      d.undo();
      steps.push(d.pieces.map(({ sprite }) => sprite).join());
    }
    expect(steps).toEqual([side.replace("blue", "white"), side, "armchair-blue-front", ""]);
    d.redo();
    d.redo();
    expect(d.pieces.map(({ sprite }) => sprite)).toEqual([side]);
    // Uma mudança nova apaga o que havia para refazer.
    d.pick(0);
    d.remove();
    expect(d.canRedo).toBe(false);
  });

  it("na mão, girar e trocar a cor valem antes de colocar, e não entram no desfazer", () => {
    const d = draft();
    d.take("armchair-blue-front", SPOT);
    d.turn();
    d.recolor("white");
    d.drop();
    expect(d.pieces[0]!.sprite).toMatch(/^armchair-white-(left|right|back)$/);
    d.undo();
    expect(d.pieces).toEqual([]);
  });

  it("girar para um lado que não cabe não conta: a peça espera com o motivo, e desfazer volta só o giro", () => {
    const d = draft();
    put(d, "sofa-blue");
    d.turn();
    expect(d.held!.problem).not.toBeNull();
    expect(d.pieces.map(({ sprite }) => sprite)).toEqual(["sofa-blue"]);
    expect([d.ready, d.canUndo]).toEqual([false, true]);
    d.undo();
    expect(d.held).toMatchObject({ piece: { sprite: "sofa-blue" }, slot: 0, problem: null });
    expect(d.pieces).toHaveLength(1);
    d.undo();
    expect(d.pieces).toEqual([]);
    // Uma peça nova ainda na mão volta para a bandeja.
    d.take("bin", SPOT);
    d.undo();
    expect(d.held).toBeNull();
  });

  it("as setas movem a escolhida, e uma sequência delas se desfaz de uma vez", () => {
    const d = draft([BIN]);
    d.pick(0);
    d.nudge(8, 0);
    d.nudge(8, 0);
    d.nudge(0, 1);
    expect(d.pieces).toEqual([{ sprite: "bin", x: 456, y: 289 }]);
    d.undo();
    expect(d.pieces).toEqual([BIN]);
    // Por cima do que não pode, ela passa e fica no lugar em que voltar a caber.
    const blocked = draft([BIN, { sprite: "bin-blue", x: 456, y: 288 }]);
    blocked.pick(0);
    blocked.nudge(8, 0);
    expect(blocked.held!.problem).toBe("occupied");
    expect(blocked.pieces[0]).toEqual(BIN);
    blocked.nudge(24, 0);
    expect(blocked.pieces[0]).toEqual({ ...BIN, x: 472 });
  });

  it("voltar ao original vale como a planta, e se desfaz", () => {
    const d = draft([BIN], 4);
    expect(d.rev).toBe(4);
    expect(d.isOriginal).toBe(false);
    d.reset();
    expect(d.isOriginal).toBe(true);
    expect(d.pieces).toEqual(loosePieces(map));
    expect(d.result()).toBeNull();
    expect(d.changed).toBe(true);
    d.undo();
    expect(d.result()).toEqual([BIN]);
    expect(d.changed).toBe(false);
  });

  it("começa pelas peças da planta quando ninguém decorou, e mexer e voltar não conta como mudança", () => {
    const d = draft(null);
    expect(d.pieces).toEqual(loosePieces(map));
    expect(d.changed).toBe(false);
    d.pick(0);
    d.remove();
    expect(d.changed).toBe(true);
    expect(d.result()).toHaveLength(loosePieces(map).length - 1);
    d.undo();
    expect(d.changed).toBe(false);
    expect(d.result()).toBeNull();
  });

  it("com o escritório cheio, a bandeja não entrega mais peças", () => {
    const many = Array.from({ length: MAX_DECOR }, () => BIN);
    const d = draft(many);
    expect(d.full).toBe(true);
    expect(d.take("bin", SPOT)).toBe(false);
    expect(d.held).toBeNull();
  });

  it("um quadro perto da parede encaixa nela", () => {
    const window = loosePieces(map).find(({ sprite }) => propDef(sprite)?.place === "wall")!;
    const d = draft();
    d.take("clock", { x: window.x, y: window.y + 40 });
    expect(d.held!.problem).toBeNull();
    expect(d.held!.piece.y).toBeLessThan(window.y + 40);
    // Longe de qualquer parede, não.
    d.moveTo(SPOT);
    expect(d.held!.problem).toBe("notWall");
  });

  it("tudo o que o rascunho aceita o servidor também aceita", () => {
    const d = draft(null);
    const sprites = DECOR_ITEMS.map(({ turns }) => turns[0]![0]!.sprite);
    let placed = 0;
    for (const [i, sprite] of sprites.entries()) for (let n = 0; n < 4; n++) {
      // Sorteio sempre igual, espalhado pelo mapa.
      const at = { x: ((i * 7919 + n * 104729) % map.widthPx), y: ((i * 15485863 + n * 32452843) % map.heightPx) };
      d.take(sprite, at);
      if (d.drop()) placed++;
      d.release();
    }
    expect(placed).toBeGreaterThan(10);
    expect(checkDecor(decorContext(map), d.pieces)).toBeNull();
  });

  it("avisa quem desenha só quando algo mudou", () => {
    const d = draft([BIN]);
    let calls = 0;
    const off = d.subscribe(() => calls++);
    d.take("bin", { x: 600, y: 300 });
    d.moveTo({ x: 601, y: 301 });
    expect(calls).toBe(1);
    d.moveTo({ x: 616, y: 300 });
    expect(calls).toBe(2);
    off();
    d.release();
    expect(calls).toBe(2);
  });
});

describe("a peça sob o clique", () => {
  const middle = (piece: DecorPiece) => {
    const { x, y, width, height } = pieceImage(piece);
    return { x: x + width / 2, y: y + height / 2 };
  };
  const RUG: DecorPiece = { sprite: "rug-diamond-blue", x: 440, y: 304 };

  it("é a da frente; o tapete, só onde não há outra", () => {
    const d = draft([RUG, BIN]);
    expect(d.at(middle(BIN), solid)).toBe(1);
    expect(d.at({ x: RUG.x - 30, y: RUG.y - 10 }, solid)).toBe(0);
    expect(d.at({ x: 10, y: 10 }, solid)).toBeNull();
  });

  it("o pedaço transparente do desenho deixa ver, e pegar, o que está atrás", () => {
    const back: DecorPiece = { sprite: "bin-blue", x: 440, y: 280 };
    const d = draft([back, BIN]);
    const point = { x: 440, y: 270 };
    expect(d.at(point, solid)).toBe(1);
    expect(d.at(point, (sprite) => sprite !== "bin")).toBe(0);
    // O ponto chega em pixels do desenho.
    const asked: unknown[] = [];
    d.at(point, (sprite, x, y) => asked.push([sprite, x, y]) > 0);
    expect(asked).toEqual([["bin", 7, 13]]);
  });

  it("um móvel da planta na frente tampa a peça", () => {
    const desk = map.props.find(({ sprite }) => sprite.startsWith("desk-"))!;
    const d = draft([RUG]);
    expect(d.at(middle(desk), solid)).toBeNull();
    const under = new Draft(map, { rev: 0, pieces: [{ sprite: "rug-diamond-blue", x: desk.x, y: desk.y }] });
    expect(under.at(middle(desk), solid)).toBeNull();
    expect(under.at(middle(desk), (sprite) => !sprite.startsWith("desk-"))).toBe(0);
  });
});

describe("o aparelho de som no rascunho (#125)", () => {
  const office = OFFICE.map;
  const device = musicPieceOf(office)!;
  const chosen = () => {
    const d = new Draft(office, { rev: 0, pieces: [BIN] });
    const slot = d.pieces.findIndex(({ sprite }) => isMusicPiece(sprite));
    d.pick(slot);
    return { d, slot };
  };

  it("entra sozinho numa decoração que não o tem, e isso não conta como mudança", () => {
    const { d } = chosen();
    expect(d.pieces).toHaveLength(2);
    expect(d.held).toMatchObject({ piece: device, problem: null });
    expect(d.stays).toBe(true);
    expect(d.changed).toBe(false);
    d.pick(d.pieces.findIndex(({ sprite }) => sprite === "bin"));
    expect(d.stays).toBe(false);
  });

  it("a seta mostra onde ele está, menos enquanto ele é o escolhido", () => {
    const { d, slot } = chosen();
    expect(d.devices).toEqual([]);
    d.release();
    expect(d.devices).toEqual([slot]);
    d.pick(d.pieces.findIndex(({ sprite }) => sprite === "bin"));
    expect(d.devices).toEqual([slot]);
  });

  it("arrastar, as setas, girar e Delete não mexem nele nem gastam um Desfazer", () => {
    const { d, slot } = chosen();
    d.moveTo({ x: device.x + 40, y: device.y });
    expect(d.drop()).toBe(true);
    d.nudge(8, 0);
    d.turn();
    d.remove();
    expect(d.pieces[slot]).toEqual(device);
    expect(d.held).toMatchObject({ slot, following: false });
    expect(d.canUndo).toBe(false);
  });

  it("trocar o aparelho muda o desenho no mesmo lugar, e desfazer volta", () => {
    const { d, slot } = chosen();
    d.recolor("music-speaker-white");
    expect(d.pieces[slot]).toEqual({ ...device, sprite: "music-speaker-white" });
    expect(d.held!.problem).toBeNull();
    expect(d.changed).toBe(true);
    d.undo();
    expect(d.pieces[slot]).toEqual(device);
  });

  it("na lista de uma pessoa, voltar ao original traz o toca-discos", () => {
    const { d } = chosen();
    d.recolor("music-tape-wood");
    d.reset();
    expect(d.pieces).toContainEqual(device);
    expect(d.result()).toBeNull();
  });
});
