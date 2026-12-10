import { beforeEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/accounts/passwords.js";
import { roleOf, UserStore } from "../src/accounts/users.js";
import { openDb, type Db } from "../src/db.js";

let db: Db;
let clock: { now: number };
let users: UserStore;

beforeEach(() => {
  db = openDb(":memory:");
  clock = { now: 1_700_000_000_000 };
  users = new UserStore(db, () => clock.now);
});

describe("senhas", () => {
  it("confere a senha certa e recusa a errada", async () => {
    const stored = await hashPassword("senha-forte-123");
    expect(stored.startsWith("scrypt$")).toBe(true);
    expect(stored).not.toContain("senha-forte-123");
    expect(await verifyPassword("senha-forte-123", stored)).toBe(true);
    expect(await verifyPassword("senha-errada-123", stored)).toBe(false);
    expect(await verifyPassword("qualquer", "lixo")).toBe(false);
  });
});

describe("nomes", () => {
  it.each([
    ["Stra\u00dfe", "STRASSE"],
    ["\u039f\u0394\u039f\u03a3", "\u03bf\u03b4\u03bf\u03c3"],
    ["L\u0131via", "Livia"],
    ["\uff21\uff4e\uff41", "Ana"],
  ])("compara nomes com NFKC e dobra de caixa: %s = %s", async (first, second) => {
    users.insert(first, await hashPassword("senha-forte-123"));
    expect(users.nameTaken(second)).toBe(true);
  });
});

describe("UserStore", () => {
  it("autentica por nome sem diferenciar maiúsculas e recusa conta desativada", async () => {
    const user = users.create("Ana", await hashPassword("senha-forte-123"))!;
    const result = { user };
    expect(await users.authenticate("ana", "senha-forte-123")).toEqual({ id: user.id, name: "Ana", isAdmin: false, isOwner: false });
    expect(await users.authenticate("ana", "senha-errada-123")).toBeNull();
    expect(await users.authenticate("ninguem", "senha-forte-123")).toBeNull();
    users.disable(result.user.id);
    expect(users.isActive(result.user.id)).toBe(false);
    expect(users.byId(result.user.id)).toBeNull();
    expect(await users.authenticate("ana", "senha-forte-123")).toBe("disabled");
    expect(users.byNameIncludingDisabled("ANA")).toMatchObject({ name: "Ana", disabled: true });
  });
});

describe("UserStore.create e o admin pela configuração", () => {
  it("create devolve null para nome que já existe (sem diferenciar caixa) e o admin vem da função dada", async () => {
    const withAdmins = new UserStore(db, () => clock.now, (name) => name.toLowerCase() === "ana");
    const ana = withAdmins.create("Ana", await hashPassword("senha-forte-123"));
    expect(ana).toMatchObject({ name: "Ana", isAdmin: true });
    expect(withAdmins.create("ANA", await hashPassword("senha-forte-123"))).toBeNull();
    expect(withAdmins.create("bia", await hashPassword("senha-forte-123"))).toMatchObject({ isAdmin: false });
  });
});

describe("UserStore.rename", () => {
  it("troca o nome pelo id; a mesma chave da própria conta vale, a de outra conta não", async () => {
    const ana = users.create("ana", await hashPassword("senha-forte-123"))!;
    users.create("bia", await hashPassword("senha-forte-123"));
    expect(users.rename(ana.id, "Ana")).toMatchObject({ id: ana.id, name: "Ana" });
    expect(users.rename(ana.id, "BIA")).toBe("taken");
    expect(await users.authenticate("Ana", "senha-forte-123")).toMatchObject({ id: ana.id, name: "Ana" });
    expect(await users.authenticate("ana", "senha-forte-123")).toMatchObject({ id: ana.id });
    expect(users.rename(ana.id, "Chefe")).toMatchObject({ id: ana.id, name: "Chefe" });
    expect(users.nameTaken("ana")).toBe(false);
    expect(await users.authenticate("chefe", "senha-forte-123")).toMatchObject({ id: ana.id, name: "Chefe" });
  });
});

describe("donos e admins promovidos (#71)", () => {
  const owners = (name: string) => name.toLowerCase() === "dona";

  it("conta da configuração é dona e admin; promovida fica admin sem ser dona, mesmo reabrindo o banco", async () => {
    const store = new UserStore(db, () => clock.now, owners);
    const dona = store.insert("dona", await hashPassword("senha-forte-123"));
    const ana = store.insert("ana", await hashPassword("senha-forte-123"));
    expect(dona).toMatchObject({ isOwner: true, isAdmin: true });
    expect(ana).toMatchObject({ isOwner: false, isAdmin: false });
    store.setAdmin(ana.id, true);
    expect(new UserStore(db, () => clock.now, owners).byId(ana.id)).toMatchObject({ isOwner: false, isAdmin: true });
    expect(await store.authenticate("ana", "senha-forte-123")).toMatchObject({ isAdmin: true });
    store.setAdmin(ana.id, false);
    expect(store.byId(ana.id)).toMatchObject({ isOwner: false, isAdmin: false });
  });

  it("enable reativa a conta, e disabled() lista só as desativadas, por nome", async () => {
    const store = new UserStore(db, () => clock.now, owners);
    const hash = await hashPassword("senha-forte-123");
    const bia = store.insert("bia", hash);
    const ana = store.insert("ana", hash);
    store.insert("caio", hash);
    store.disable(bia.id);
    store.disable(ana.id);
    expect(store.disabled()).toEqual([{ id: ana.id, name: "ana" }, { id: bia.id, name: "bia" }]);
    expect(await store.authenticate("bia", "senha-forte-123")).toBe("disabled");
    store.enable(bia.id);
    expect(await store.authenticate("bia", "senha-forte-123")).toMatchObject({ id: bia.id });
    expect(store.disabled()).toEqual([{ id: ana.id, name: "ana" }]);
  });

  it("roleOf: dono, admin ou nada", () => {
    expect(roleOf({ isOwner: true, isAdmin: true })).toBe("owner");
    expect(roleOf({ isOwner: false, isAdmin: true })).toBe("admin");
    expect(roleOf({ isOwner: false, isAdmin: false })).toBeNull();
  });
});
