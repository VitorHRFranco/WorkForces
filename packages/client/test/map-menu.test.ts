import { FEATURE_ADMIN, type AgentInfo, type PlayerRole, type PullRequest } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { mapMenuAt } from "../src/office/map-menu";
import { OfficeState } from "../src/office/office-state";

const PR: PullRequest = { number: 7, url: "https://github.com/loja/site/pull/7", ci: "passed", draft: false };

const agent = (ownerId: number, pr?: PullRequest): AgentInfo => ({
  id: `0b8e3f2a-5c1d-4e6f-8a7b-9c0d1e2f3a4${ownerId}`,
  ownerId,
  ownerName: ownerId === 1 ? "ana" : "bia",
  label: "site",
  status: "idle",
  connected: true,
  ownerAway: false,
  ...(pr ? { pr } : {}),
});

/** Ana é você, na mesa-1; bia está no escritório, na mesa-2; caio saiu e ainda tem a mesa-3; a mesa-4 é livre. */
function office({ isAdmin = true, features = [FEATURE_ADMIN] as string[], bia }: { isAdmin?: boolean; features?: string[]; bia?: PlayerRole } = {}): OfficeState {
  const state = new OfficeState();
  state.apply({
    type: "welcome",
    protocol: 2,
    me: { id: 1, name: "ana", isAdmin, isOwner: false, deskId: "mesa-1" },
    players: [
      { id: 1, name: "ana", x: 0, y: 0, dir: "down", moving: false },
      { id: 2, name: "bia", x: 0, y: 0, dir: "down", moving: false, ...(bia ? { role: bia } : {}) },
    ],
    agents: [],
    desks: [
      { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false },
      { id: "mesa-2", ownerId: 2, ownerName: "bia", closed: false },
      { id: "mesa-3", ownerId: 3, ownerName: "caio", closed: false },
      { id: "mesa-4", ownerId: null, ownerName: null, closed: false },
    ],
    chat: [],
    features,
  });
  return state;
}

const BIA = { kind: "desk", desk: { userId: 2, name: "bia", away: false } };
const CAIO = { kind: "desk", desk: { userId: 3, name: "caio", away: true } };

describe("o botão direito numa mesa", () => {
  it("abre o menu da pessoa, no escritório ou fora dele", () => {
    expect(mapMenuAt(office(), null, "mesa-2")).toEqual(BIA);
    expect(mapMenuAt(office(), null, "mesa-3")).toEqual(CAIO);
  });

  it("nada na própria mesa, numa livre, numa que não existe ou fora de todas", () => {
    for (const deskId of ["mesa-1", "mesa-4", "mesa-99", null]) expect(mapMenuAt(office(), null, deskId), String(deskId)).toBeNull();
  });

  it("nada para quem não é admin, num servidor sem administração, ou antes de entrar", () => {
    expect(mapMenuAt(office({ isAdmin: false }), null, "mesa-3")).toBeNull();
    expect(mapMenuAt(office({ features: [] }), null, "mesa-3")).toBeNull();
    expect(mapMenuAt(new OfficeState(), null, "mesa-3")).toBeNull();
  });

  it("nada na mesa do dono que está no escritório; na de outro admin, abre", () => {
    expect(mapMenuAt(office({ bia: "owner" }), null, "mesa-2")).toBeNull();
    expect(mapMenuAt(office({ bia: "admin" }), null, "mesa-2")).toEqual(BIA);
  });
});

describe("o botão direito num robô", () => {
  it("no seu, o menu do agente, mesmo em cima da sua mesa", () => {
    const mine = agent(1);
    expect(mapMenuAt(office(), mine, "mesa-1")).toEqual({ kind: "agent", agent: mine, mine: true, pr: null });
  });

  it("no de um colega com PR, o menu do PR vem antes do da mesa", () => {
    const hers = agent(2, PR);
    expect(mapMenuAt(office(), hers, "mesa-2")).toEqual({ kind: "agent", agent: hers, mine: false, pr: PR });
  });

  it("no de um colega sem PR, vale a mesa embaixo dele", () => {
    expect(mapMenuAt(office(), agent(2), "mesa-2")).toEqual(BIA);
    expect(mapMenuAt(office({ isAdmin: false }), agent(2), "mesa-2")).toBeNull();
  });
});
