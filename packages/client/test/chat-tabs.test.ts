import { describe, expect, it } from "vitest";
import { chatTabs, conversationOf } from "../src/office/chat-tabs";
import { setLang } from "../src/i18n";

setLang("pt-BR");

const pm = (id: number, fromId: number, toId: number) => ({ id, fromId, toId, name: "x", text: "t", at: id });
const source = (online: number[]) => ({
  office: [{ id: 1, fromId: 2, name: "bia", text: "oi", at: 1 }],
  privates: new Map([
    [2, [pm(1, 2, 1), pm(2, 2, 1)]],
    [3, [pm(3, 1, 3)]],
  ]),
  nameOf: (id: number) => ({ 2: "bia", 3: "carla" })[id] ?? "?",
  isOnline: (id: number) => online.includes(id),
});

describe("chatTabs (#76)", () => {
  it("a geral primeiro, depois uma por conversa aberta, com o nome e as não lidas", () => {
    const tabs = chatTabs(source([2, 3]), [2, 3], new Map([["office", 1]]));
    expect(tabs).toEqual([
      { id: "office", label: "Escritório", unread: 0, offline: false },
      { id: 2, label: "bia", unread: 2, offline: false },
      { id: 3, label: "carla", unread: 1, offline: false },
    ]);
  });

  it("o visto até a última zera as não lidas da aba", () => {
    const tabs = chatTabs(source([2, 3]), [2], new Map<"office" | number, number | null>([["office", 1], [2, 2]]));
    expect(tabs.find((tab) => tab.id === 2)?.unread).toBe(0);
  });

  it("com a pessoa fora do escritório, a aba fica offline", () => {
    const tabs = chatTabs(source([2]), [2, 3], new Map());
    expect(tabs.find((tab) => tab.id === 3)?.offline).toBe(true);
    expect(tabs.find((tab) => tab.id === 2)?.offline).toBe(false);
  });

  it("conversationOf: a outra pessoa da privada", () => {
    expect(conversationOf(pm(1, 2, 1), 1)).toBe(2);
    expect(conversationOf(pm(1, 1, 3), 1)).toBe(3);
  });
});

describe("chatTabs: sala de reunião (#78)", () => {
  it("dentro da sala, a aba da sala vem primeiro, com as não lidas dela", () => {
    const room = [{ id: 5, fromId: 2, name: "bia", text: "oi", at: 5, room: "reuniao" }];
    const tabs = chatTabs({ ...source([2]), room }, [2], new Map([["office", 1]]));
    expect(tabs.map((tab) => tab.id)).toEqual(["room", "office", 2]);
    expect(tabs[0]).toEqual({ id: "room", label: "Sala de reunião", unread: 1, offline: false });
  });

  it("fora da sala (room null), não há aba da sala", () => {
    expect(chatTabs({ ...source([2]), room: null }, [], new Map()).map((tab) => tab.id)).toEqual(["office"]);
  });
});
