import { describe, expect, it } from "vitest";
import { createAccountServices, disableUser } from "../src/accounts/index.js";
import type { User } from "../src/accounts/users.js";
import { openDb } from "../src/db.js";
import { World } from "../src/realtime/world.js";
import { createUser, officeMap } from "./helpers/setup.js";

const IDS = ["mesa-1", "mesa-2"];

describe("DeskStore", () => {
  it("dá a primeira mesa livre na ordem do mapa e a mesma nas próximas vezes; sem mesa livre, nenhuma", async () => {
    const accounts = createAccountServices(openDb(":memory:"), Date.now);
    const ana = await createUser(accounts, "ana");
    const bia = await createUser(accounts, "bia");
    const caio = await createUser(accounts, "caio");
    expect(accounts.desks.ensure(ana.id, IDS)).toEqual({ deskId: "mesa-1", changed: true });
    expect(accounts.desks.ensure(bia.id, IDS)).toEqual({ deskId: "mesa-2", changed: true });
    expect(accounts.desks.ensure(ana.id, IDS)).toEqual({ deskId: "mesa-1", changed: false });
    expect(accounts.desks.ensure(caio.id, IDS)).toEqual({ deskId: null, changed: false });
    expect(accounts.desks.owners()).toEqual(
      new Map([
        ["mesa-1", { id: ana.id, name: "ana" }],
        ["mesa-2", { id: bia.id, name: "bia" }],
      ]),
    );
  });

  it("troca a mesa que saiu do mapa e libera a mesa de quem foi desativado", async () => {
    const accounts = createAccountServices(openDb(":memory:"), Date.now);
    const ana = await createUser(accounts, "ana");
    const bia = await createUser(accounts, "bia");
    accounts.desks.ensure(ana.id, IDS);
    expect(accounts.desks.ensure(ana.id, ["mesa-2"])).toEqual({ deskId: "mesa-2", changed: true });
    disableUser(accounts, ana.id);
    expect(accounts.desks.owners().size).toBe(0);
    expect(accounts.desks.ensure(bia.id, ["mesa-2"])).toEqual({ deskId: "mesa-2", changed: true });
  });

  it("o banco não aceita duas pessoas na mesma mesa", async () => {
    const db = openDb(":memory:");
    const accounts = createAccountServices(db, Date.now);
    const ana = await createUser(accounts, "ana");
    const bia = await createUser(accounts, "bia");
    accounts.desks.ensure(ana.id, IDS);
    expect(() => db.prepare("update users set desk_id = 'mesa-1' where id = ?").run(bia.id)).toThrow(/UNIQUE/);
  });
  it("guarda quem fechou a mesa; conta desativada não conta", async () => {
    const accounts = createAccountServices(openDb(":memory:"), Date.now);
    const ana = await createUser(accounts, "ana");
    const bia = await createUser(accounts, "bia");
    expect(accounts.desks.closedOwners()).toEqual(new Set());
    accounts.desks.setClosed(ana.id, true);
    accounts.desks.setClosed(bia.id, true);
    accounts.desks.setClosed(bia.id, false);
    expect(accounts.desks.closedOwners()).toEqual(new Set([ana.id]));
    disableUser(accounts, ana.id);
    expect(accounts.desks.closedOwners()).toEqual(new Set());
  });

  it("conta desativada não ganha mesa e o disable repetido libera a mesa gravada", async () => {
    const db = openDb(":memory:");
    const accounts = createAccountServices(db, Date.now);
    const ana = await createUser(accounts, "ana");
    const bia = await createUser(accounts, "bia");
    disableUser(accounts, ana.id);
    expect(accounts.desks.ensure(ana.id, IDS)).toEqual({ deskId: null, changed: false });
    db.prepare("update users set desk_id = 'mesa-2' where id = ?").run(ana.id);
    accounts.users.disable(ana.id);
    expect(accounts.desks.ensure(bia.id, ["mesa-2"])).toEqual({ deskId: "mesa-2", changed: true });
  });
});

describe("DeskStore.fit: a planta mudou (#126)", () => {
  const ids = (count: number) => Array.from({ length: count }, (_, i) => `mesa-${i + 1}`);
  /** Uma pessoa em cada uma destas mesas; devolve a mesa de cada uma, na mesma ordem. */
  async function seated(...desks: number[]) {
    const db = openDb(":memory:");
    const accounts = createAccountServices(db, Date.now);
    const users: User[] = [];
    for (const desk of desks) {
      const user = await createUser(accounts, `pessoa-${desk}`);
      accounts.desks.claim(user.id, `mesa-${desk}`, ids(12));
      users.push(user);
    }
    const now = () => users.map(({ id }) => (db.prepare("select desk_id from users where id = ?").get(id) as { desk_id: string | null }).desk_id);
    return { accounts, users, now };
  }

  it("com todas as mesas no mapa, nada muda, mesmo com tudo ocupado", async () => {
    const { accounts, now } = await seated(4, 3, 2, 1);
    expect(accounts.desks.fit(ids(4))).toEqual({ ok: true, moved: 0 });
    expect(now()).toEqual(["mesa-4", "mesa-3", "mesa-2", "mesa-1"]);
  });

  it("quem perdeu a mesa passa para a primeira livre; quem ainda tem a sua fica nela", async () => {
    const { accounts, now } = await seated(8, 2, 6);
    expect(accounts.desks.fit(ids(4))).toEqual({ ok: true, moved: 2 });
    expect(now()).toEqual(["mesa-3", "mesa-2", "mesa-1"]);
  });

  it("a ordem é a do número da mesa: a 10 vem depois da 9", async () => {
    const { accounts, now } = await seated(10, 9);
    expect(accounts.desks.fit(ids(8))).toEqual({ ok: true, moved: 2 });
    expect(now()).toEqual(["mesa-2", "mesa-1"]);
  });

  it("com mais gente do que mesas, recusa sem mudar ninguém; expulsar alguém libera a troca", async () => {
    const { accounts, users, now } = await seated(1, 2, 3, 4, 8);
    expect(accounts.desks.fit(ids(4))).toEqual({ ok: false, people: 5, desks: 4 });
    expect(now()).toEqual(["mesa-1", "mesa-2", "mesa-3", "mesa-4", "mesa-8"]);
    disableUser(accounts, users[0]!.id);
    expect(accounts.desks.fit(ids(4))).toEqual({ ok: true, moved: 1 });
    expect(now()).toEqual([null, "mesa-2", "mesa-3", "mesa-4", "mesa-1"]);
  });

  it("quem não tem mesa não conta e continua sem", async () => {
    const { accounts } = await seated(1, 2, 3, 4);
    await createUser(accounts, "visita");
    expect(accounts.desks.fit(ids(4))).toEqual({ ok: true, moved: 0 });
    expect(accounts.desks.owners().size).toBe(4);
  });
});

describe("World: mesas", () => {
  it("lista as mesas na ordem do mapa, com o dono, e avisa o que mudou", () => {
    const world = new World(officeMap(), new Map([["mesa-2", { id: 7, name: "bia" }], ["mesa-99", { id: 9, name: "zé" }]]));
    expect(world.desks()[0]).toEqual({ id: "mesa-1", ownerId: null, ownerName: null, closed: false });
    expect(world.desks()[1]).toEqual({ id: "mesa-2", ownerId: 7, ownerName: "bia", closed: false });
    expect(world.deskIdOf(9)).toBeNull();
    expect(world.setDesk({ id: 8, name: "caio" }, "mesa-1")).toEqual([{ id: "mesa-1", ownerId: 8, ownerName: "caio", closed: false }]);
    expect(world.setDesk({ id: 8, name: "caio" }, "mesa-1")).toEqual([]);
    expect(world.setDesk({ id: 8, name: "caio" }, "mesa-3")).toEqual([
      { id: "mesa-1", ownerId: null, ownerName: null, closed: false },
      { id: "mesa-3", ownerId: 8, ownerName: "caio", closed: false },
    ]);
    expect(world.deskIdOf(8)).toBe("mesa-3");
  });

  it("mesa fechada vale para a pessoa: aparece na mesa dela e segue com ela", () => {
    const world = new World(officeMap(), new Map([["mesa-1", { id: 7, name: "bia" }]]), new Set([7]));
    expect(world.desks()[0]).toEqual({ id: "mesa-1", ownerId: 7, ownerName: "bia", closed: true });
    expect(world.isClosed(7)).toBe(true);
    expect(world.setClosed({ id: 7, name: "bia" }, true)).toEqual([]);
    expect(world.setClosed({ id: 7, name: "bia" }, false)).toEqual([{ id: "mesa-1", ownerId: 7, ownerName: "bia", closed: false }]);
    expect(world.setClosed({ id: 8, name: "caio" }, true)).toEqual([]); // sem mesa: só guarda
    expect(world.setDesk({ id: 8, name: "caio" }, "mesa-2")).toEqual([{ id: "mesa-2", ownerId: 8, ownerName: "caio", closed: true }]);
  });

  it("a mesa reatribuída não fica apontada para o dono antigo", () => {
    const world = new World(officeMap(), new Map([["mesa-1", { id: 7, name: "bia" }]]));
    world.setDesk({ id: 8, name: "caio" }, "mesa-1");
    expect(world.deskIdOf(7)).toBeNull();
    expect(world.deskIdOf(8)).toBe("mesa-1");
  });
});

describe("DeskStore.claim: trocar de mesa (#63)", () => {
  it("fica com a mesa livre e libera a antiga; a de outra pessoa é recusada, a que não existe também, e a própria não muda nada", async () => {
    const accounts = createAccountServices(openDb(":memory:"), Date.now);
    const ana = await createUser(accounts, "ana");
    const bia = await createUser(accounts, "bia");
    const ids = ["mesa-1", "mesa-2", "mesa-3"];
    accounts.desks.ensure(ana.id, ids);
    accounts.desks.ensure(bia.id, ids);
    expect(accounts.desks.claim(ana.id, "mesa-3", ids)).toBe("ok");
    expect(accounts.desks.owners()).toEqual(
      new Map([
        ["mesa-2", { id: bia.id, name: "bia" }],
        ["mesa-3", { id: ana.id, name: "ana" }],
      ]),
    );
    expect(accounts.desks.claim(ana.id, "mesa-2", ids)).toBe("taken");
    expect(accounts.desks.claim(ana.id, "mesa-99", ids)).toBe("unknown");
    expect(accounts.desks.claim(ana.id, "mesa-3", ids)).toBe("same");
    expect(accounts.desks.owners().get("mesa-3")).toEqual({ id: ana.id, name: "ana" });
  });

  it("a mesa de quem foi desativado está livre", async () => {
    const accounts = createAccountServices(openDb(":memory:"), Date.now);
    const ana = await createUser(accounts, "ana");
    const bia = await createUser(accounts, "bia");
    accounts.desks.ensure(ana.id, IDS);
    accounts.desks.ensure(bia.id, IDS);
    disableUser(accounts, bia.id);
    expect(accounts.desks.claim(ana.id, "mesa-2", IDS)).toBe("ok");
  });
});

describe("DeskStyleStore (#63)", () => {
  it("guarda o estilo de cada conta; o que não vale mais volta null e fica fora do all()", async () => {
    const db = openDb(":memory:");
    const accounts = createAccountServices(db, Date.now);
    const ana = await createUser(accounts, "ana");
    const bia = await createUser(accounts, "bia");
    const style = { v: 1, desk: "gray", laptop: "light", plant: "flowers", toy: "duck" } as const;
    expect(accounts.deskStyles.get(ana.id)).toBeNull();
    accounts.deskStyles.set(ana.id, style);
    expect(accounts.deskStyles.get(ana.id)).toEqual(style);
    db.prepare("update users set desk_style = ? where id = ?").run('{"v":1,"desk":"pink","laptop":"dark","plant":"none"}', bia.id);
    expect(accounts.deskStyles.get(bia.id)).toBeNull();
    expect(accounts.deskStyles.all()).toEqual(new Map([[ana.id, style]]));
    // Banir, reiniciar o servidor e desbanir não pode perder o estilo (#75): o World nasce do all().
    disableUser(accounts, ana.id);
    expect(accounts.deskStyles.all()).toEqual(new Map([[ana.id, style]]));
  });
});
