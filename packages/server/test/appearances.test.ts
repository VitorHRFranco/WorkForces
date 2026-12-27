import { LEGACY, appearanceKey } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { AppearanceStore } from "../src/accounts/appearances.js";
import { openDb } from "../src/db.js";

function setup() {
  const db = openDb(":memory:");
  db.prepare("insert into users (name, name_key, password_hash, created_at) values ('ana', 'ana', 'x', 0)").run();
  const id = (db.prepare("select id from users").get() as { id: number }).id;
  return { db, id, store: new AppearanceStore(db) };
}

describe("AppearanceStore", () => {
  it("sem nada gravado, get dá null", () => {
    const { store, id } = setup();
    expect(store.get(id)).toBeNull();
  });

  it("grava e devolve uma aparência igual", () => {
    const { store, id } = setup();
    store.set(id, LEGACY[3]!);
    expect(appearanceKey(store.get(id)!)).toBe(appearanceKey(LEGACY[3]!));
  });

  it("aparência gravada antes dos olhos e dos chapéus sai completa", () => {
    const { store, db, id } = setup();
    const { eyes: _eyes, hat: _hat, ...old } = LEGACY[3]!;
    db.prepare("update users set appearance = ? where id = ?").run(JSON.stringify(old), id);
    expect(store.get(id)).toEqual({ ...old, eyes: "Blue", hat: null });
  });

  it("os olhos e o chapéu escolhidos voltam iguais", () => {
    const { store, id } = setup();
    const chosen = { ...LEGACY[3]!, eyes: "Green" as const, hat: { style: "cap" as const, color: "Red" as const } };
    store.set(id, chosen);
    expect(store.get(id)).toEqual(chosen);
  });

  it("aparência de catálogo antigo ou texto quebrado sai null", () => {
    const { store, db, id } = setup();
    db.prepare("update users set appearance = ? where id = ?").run(JSON.stringify({ ...LEGACY[0]!, v: 0 }), id);
    expect(store.get(id)).toBeNull();
    db.prepare("update users set appearance = ? where id = ?").run("{quebrado", id);
    expect(store.get(id)).toBeNull();
  });
});
