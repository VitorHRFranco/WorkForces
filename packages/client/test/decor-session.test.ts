import { FEATURE_DECOR, musicPieceOf, type ClientToServer, type DecorPiece, type ServerToClient } from "@workforces/protocol";
import { beforeEach, describe, expect, it } from "vitest";
import { DecorSession } from "../src/decor/session";
import { OfficeState } from "../src/office/office-state";
import { OFFICE } from "./fixtures/maps";

const BIN: DecorPiece = { sprite: "bin", x: 440, y: 288 };
const ANA = { id: 1, name: "ana" };
const BIA = { id: 2, name: "bia" };

let state: OfficeState;
let sent: ClientToServer[];
let notices: string[];
let online: boolean;
let session: DecorSession;

const welcome = (rev = 0, pieces: DecorPiece[] | null = null, more: object = {}) =>
  state.apply({
    type: "welcome",
    protocol: 3,
    me: { id: 1, name: "ana", isAdmin: true, isOwner: true, deskId: null },
    players: [],
    agents: [],
    desks: [],
    chat: [],
    features: [FEATURE_DECOR],
    decor: { rev, pieces },
    ...more,
  } as ServerToClient);
const turn = (by: typeof ANA | null) => state.apply({ type: "decorTurn", by });
const refused = (reason: "turn" | "rev" | "invalid") => state.apply({ type: "decorRefused", reason });
/** Entra no modo e coloca uma lixeira. */
const start = () => {
  session.open();
  turn(ANA);
  const { draft } = session;
  draft!.take(BIN.sprite, BIN);
  draft!.drop();
  sent.length = 0;
  return draft!;
};

beforeEach(() => {
  state = new OfficeState();
  sent = [];
  notices = [];
  online = true;
  session = new DecorSession({
    state,
    map: () => OFFICE.map,
    send: (message) => {
      if (online) sent.push(message);
      return online;
    },
    onNotice: (key, params) => notices.push([key, ...Object.values(params ?? {})].join(" ")),
  });
  welcome();
});

describe("a vez de decorar (#127)", () => {
  it("só o dono e os admins, num servidor que guarda a decoração, e já dentro do escritório", () => {
    expect(session.allowed).toBe(true);
    welcome(0, null, { features: [] });
    expect(session.allowed).toBe(false);
    welcome(0, null, { choosing: true });
    expect(session.allowed).toBe(false);
    welcome(0, null, { me: { ...state.me!, isAdmin: false, isOwner: false } });
    expect(session.allowed).toBe(false);
    session.open();
    expect(sent).toEqual([]);
  });

  it("com a vez livre, o modo abre com a decoração de agora", () => {
    welcome(5, [BIN]);
    session.open();
    expect(sent).toEqual([{ type: "decorOpen" }]);
    expect(session.draft).toBeNull();
    turn(ANA);
    // Com o aparelho de som, que fica sempre (#125).
    expect(session.draft!.pieces).toEqual([musicPieceOf(OFFICE.map), BIN]);
    expect(session.draft!.rev).toBe(5);
    session.close();
    expect(sent.at(-1)).toEqual({ type: "decorClose" });
    expect(session.draft).toBeNull();
  });

  it("com outra pessoa decorando, pergunta: esperar fecha a pergunta, e assumir toma a vez", () => {
    session.open();
    turn(BIA);
    expect(session.takenBy).toEqual(BIA);
    session.wait();
    expect(session.takenBy).toBeNull();
    session.open();
    turn(BIA);
    session.take();
    expect(sent.at(-1)).toEqual({ type: "decorOpen", take: true });
    turn(ANA);
    expect(session.takenBy).toBeNull();
    expect(session.draft).not.toBeNull();
    expect(notices).toEqual([]);
  });

  it("outra pessoa assume, ou o cargo cai: o modo fecha e diz por quê", () => {
    start();
    turn(BIA);
    expect(session.draft).toBeNull();
    start();
    turn(null);
    expect(session.draft).toBeNull();
    expect(notices).toEqual(["decor.lostTurn bia", "decor.lostRole"]);
    // A vez já não é daqui: não há o que devolver.
    expect(sent).toEqual([]);
  });

  it("uma resposta que chega depois de desistir não abre o modo, e a vez volta", () => {
    session.open();
    session.close();
    sent.length = 0;
    turn(ANA);
    expect(session.draft).toBeNull();
    expect(sent).toEqual([{ type: "decorClose" }]);
  });
});

describe("salvar (#127)", () => {
  it("manda a lista com o número de onde saiu, e fecha quando o servidor confirma", () => {
    welcome(2, null);
    const draft = start();
    draft.reset();
    draft.pick(0);
    draft.remove();
    session.save();
    expect(sent).toEqual([{ type: "decorSave", rev: 2, pieces: draft.pieces }]);
    expect(session.saving).toBe(true);
    session.save();
    expect(sent).toHaveLength(1);
    state.apply({ type: "decorUpdated", rev: 3, pieces: [...draft.pieces], by: ANA });
    expect(session.draft).toBeNull();
    expect(notices).toEqual(["decor.saved"]);
  });

  it("sem nenhuma mudança, salvar só fecha", () => {
    session.open();
    turn(ANA);
    session.save();
    expect(sent.at(-1)).toEqual({ type: "decorClose" });
    expect(session.draft).toBeNull();
    expect(notices).toEqual([]);
  });

  it("com uma peça na mão sem caber, ou sem conexão, nada sai e o rascunho fica", () => {
    const draft = start();
    draft.take("sofa-blue", OFFICE.map.spawn);
    session.save();
    expect(sent).toEqual([]);
    draft.release();
    online = false;
    session.save();
    expect(session.saving).toBe(false);
    expect(session.draft).toBe(draft);
    expect(notices).toEqual(["decor.offline"]);
  });

  it("recusada, a decoração continua aberta para corrigir; se a vez já não era sua ou ela mudou, o modo fecha", () => {
    const draft = start();
    session.save();
    refused("invalid");
    expect(session.draft).toBe(draft);
    expect(session.saving).toBe(false);
    session.save();
    refused("rev");
    expect(session.draft).toBeNull();
    expect(sent.at(-1)).toEqual({ type: "decorClose" });
    start();
    session.save();
    refused("turn");
    expect(session.draft).toBeNull();
    expect(notices).toEqual(["decor.refused", "decor.changed", "decor.changed"]);
  });

  it("os outros ficam sabendo quem mudou", () => {
    state.apply({ type: "decorUpdated", rev: 1, pieces: [BIN], by: BIA });
    expect(notices).toEqual(["decor.changedBy bia"]);
  });
});

describe("a conexão cai no meio (#127)", () => {
  it("na volta, pede a vez de novo e o rascunho continua", () => {
    const draft = start();
    welcome();
    session.reconnected();
    expect(sent).toEqual([{ type: "decorOpen" }]);
    turn(ANA);
    expect(session.draft).toBe(draft);
    expect(notices).toEqual([]);
  });

  it("se nesse meio-tempo a decoração mudou, ou outra pessoa pegou a vez, avisa e fecha", () => {
    start();
    welcome(1, [BIN]);
    session.reconnected();
    expect(session.draft).toBeNull();
    welcome();
    start();
    session.reconnected();
    turn(BIA);
    expect(session.draft).toBeNull();
    expect(notices).toEqual(["decor.changed", "decor.lostTurn bia"]);
  });

  it("caiu logo depois de salvar: se o que está lá é o seu, valeu", () => {
    const draft = start();
    session.save();
    welcome(1, [...draft.pieces]);
    session.reconnected();
    expect(session.draft).toBeNull();
    expect(notices).toEqual(["decor.saved"]);
  });

  it("caiu antes de o salvar chegar: dá para salvar de novo", () => {
    const draft = start();
    session.save();
    welcome();
    session.reconnected();
    expect(session.saving).toBe(false);
    turn(ANA);
    session.save();
    expect(sent.at(-1)).toMatchObject({ type: "decorSave", rev: 0 });
    expect(session.draft).toBe(draft);
  });

  it("voltou sem o cargo: fecha e avisa", () => {
    start();
    welcome(0, null, { me: { id: 1, name: "ana", isAdmin: false, isOwner: false, deskId: null } });
    session.reconnected();
    expect(session.draft).toBeNull();
    expect(notices).toEqual(["decor.lostRole"]);
  });
});
