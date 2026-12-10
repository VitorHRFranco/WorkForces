import { FEATURE_ADMIN } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { adminButtons } from "../src/office/admin-actions";
import type { PersonRow } from "../src/office/people-list";

const row = (id: number, role: PersonRow["role"] = null): PersonRow => ({ id, name: `p${id}`, me: false, agents: 0, deskId: null, status: undefined, role, note: null });
const admin = { id: 1, isAdmin: true, isOwner: false };
const owner = { id: 1, isAdmin: true, isOwner: true };
const features = [FEATURE_ADMIN];

describe("adminButtons (#71)", () => {
  it("pessoa comum: expulsar, banir e promover", () => {
    expect(adminButtons(admin, row(2), features)).toEqual(["kick", "ban", "promote"]);
  });

  it("outro admin: expulsar, banir e tirar admin (o dono também pode)", () => {
    expect(adminButtons(admin, row(2, "admin"), features)).toEqual(["kick", "ban", "demote"]);
    expect(adminButtons(owner, row(2, "admin"), features)).toEqual(["kick", "ban", "demote"]);
  });

  it("nada para o dono, para a própria linha, para quem não é admin ou sem FEATURE_ADMIN", () => {
    expect(adminButtons(admin, row(2, "owner"), features)).toEqual([]);
    expect(adminButtons(owner, row(1, "owner"), features)).toEqual([]);
    expect(adminButtons(admin, { ...row(1), me: true }, features)).toEqual([]);
    expect(adminButtons({ id: 1, isAdmin: false, isOwner: false }, row(2), features)).toEqual([]);
    expect(adminButtons(admin, row(2), [])).toEqual([]);
  });
});
