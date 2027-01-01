import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { migrate, openDb } from "../src/db.js";

describe("openDb", () => {
  it("cria as tabelas e marca a versão", () => {
    const db = openDb(":memory:");
    const tables = (db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name").all() as { name: string }[]).map((row) => row.name);
    expect(tables).toEqual(["boards", "bridge_tokens", "decor", "invites", "office_stats", "scheduled_guests", "scheduled_meetings", "sessions", "users"]);
    expect(db.pragma("user_version", { simple: true })).toBe(10);
    db.close();
  });

  it("a mesa de cada pessoa começa aberta", () => {
    const db = openDb(":memory:");
    db.prepare("insert into users (name, name_key, password_hash, created_at) values ('ana', 'ana', 'x', 0)").run();
    expect(db.prepare("select desk_closed from users").get()).toEqual({ desk_closed: 0 });
    db.close();
  });

  it("a tabela users tem a coluna appearance, vazia para quem nunca escolheu", () => {
    const db = openDb(":memory:");
    const columns = (db.pragma("table_info(users)") as { name: string }[]).map((column) => column.name);
    expect(columns).toContain("appearance");
    db.prepare("insert into users (name, name_key, password_hash, created_at) values ('ana', 'ana', 'x', 0)").run();
    expect(db.prepare("select appearance from users").get()).toEqual({ appearance: null });
    db.close();
  });

  it("um banco já migrado até a versão anterior ganha a coluna sem perder as contas", () => {
    const db = new Database(":memory:");
    db.pragma("user_version = 3");
    db.exec("create table users (id integer primary key, name text not null, desk_closed integer not null default 0)");
    db.prepare("insert into users (name) values ('ana')").run();
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(10);
    expect(db.prepare("select name, appearance from users").get()).toEqual({ name: "ana", appearance: null });
    db.close();
  });

  it("migrar de novo não muda nada", () => {
    const db = openDb(":memory:");
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(10);
    db.close();
  });

  it("da versão 3 para a 4 com a tabela inteira da versão 3: a conta continua igual e ganha appearance null", () => {
    const db = new Database(":memory:");
    migrate(db, 3);
    expect(db.pragma("user_version", { simple: true })).toBe(3);
    db.prepare("insert into users (name, name_key, password_hash, is_admin, disabled_at, created_at, desk_id, desk_closed) values ('Ana', 'ana', 'hash', 0, null, 123, 'mesa-1', 1)").run();
    const before = db.prepare("select * from users").get() as Record<string, unknown>;
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(10);
    expect(db.prepare("select * from users").get()).toEqual({ ...before, appearance: null, desk_style: null, robot_style: null });
    db.close();
  });

  it("da versão 6 para a 7: mantém os dados existentes e cria as tabelas de reuniões marcadas (#124)", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    migrate(db, 6);
    expect(db.pragma("user_version", { simple: true })).toBe(6);
    db.prepare(
      "insert into users (name, name_key, password_hash, is_admin, disabled_at, created_at, desk_id, desk_closed, appearance, desk_style, robot_style) values ('Ana', 'ana', 'hash', 1, null, 100, 'mesa-1', 0, null, null, null)",
    ).run();
    const before = db.prepare("select * from users").get() as Record<string, unknown>;
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(10);
    expect(db.prepare("select * from users").get()).toEqual(before);
    const tables = (db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name").all() as { name: string }[]).map((row) => row.name);
    expect(tables).toContain("scheduled_meetings");
    expect(tables).toContain("scheduled_guests");
    db.close();
  });

  it("da versão 7 para a 8: mantém usuários e reuniões marcadas intactos e cria a tabela boards (#119)", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    migrate(db, 7);
    expect(db.pragma("user_version", { simple: true })).toBe(7);
    db.prepare(
      "insert into users (name, name_key, password_hash, is_admin, disabled_at, created_at, desk_id, desk_closed, appearance, desk_style, robot_style) values ('Ana', 'ana', 'hash', 1, null, 100, 'mesa-1', 0, null, null, null)",
    ).run();
    const user = db.prepare("select * from users").get() as Record<string, unknown>;
    db.prepare("insert into scheduled_meetings (room, title, starts_at, minutes, host_id) values ('reuniao', 'Daily', 1000, 30, ?)").run(user.id);
    const meetingBefore = db.prepare("select * from scheduled_meetings").get() as Record<string, unknown>;
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(10);
    expect(db.prepare("select * from users").get()).toEqual(user);
    expect(db.prepare("select * from scheduled_meetings").get()).toEqual(meetingBefore);
    const columns = (db.pragma("table_info(boards)") as { name: string }[]).map((column) => column.name);
    expect(columns).toEqual(["room", "data", "updated_at"]);
    db.close();
  });

  it("da versão 9 para a 10: mantém as contas e a decoração, e cria a tabela dos números (#176)", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    migrate(db, 9);
    db.prepare("insert into users (name, name_key, password_hash, created_at, desk_id) values ('Ana', 'ana', 'hash', 100, 'mesa-1')").run();
    db.prepare("insert into decor (map, data, rev, updated_at) values ('office.tmj', '[]', 3, 200)").run();
    const before = [db.prepare("select * from users").all(), db.prepare("select * from decor").all()];
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(10);
    expect([db.prepare("select * from users").all(), db.prepare("select * from decor").all()]).toEqual(before);
    expect((db.pragma("table_info(office_stats)") as { name: string }[]).map((column) => column.name)).toEqual(["hour", "kind", "value"]);
    db.close();
  });
});
