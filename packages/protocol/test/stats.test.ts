import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ClientToServer, isStatsPiece, mergeStats, parseOfficeMap, pieceImage, ServerToClient, STAT_PEAKS, STAT_SUMS } from "../src/index.js";

describe("números do escritório (#176)", () => {
  it("junta dois períodos: soma os tempos e as contagens, e fica com o maior dos recordes", () => {
    expect(mergeStats({ agentMs: 10, people: 3, agentsAtOnce: 5 }, { agentMs: 5, talkMs: 7, people: 6, agentsAtOnce: 2 })).toEqual({ agentMs: 15, talkMs: 7, people: 6, agentsAtOnce: 5 });
    expect(mergeStats({}, {})).toEqual({});
  });

  it("nenhum número é das duas contas, e não há nada que diga de quem ou onde", () => {
    const all = [...STAT_SUMS, ...STAT_PEAKS];
    expect(new Set(all).size).toBe(all.length);
    expect(all).toEqual(["agentMs", "talkMs", "meetingMs", "meetings", "messages", "react:thumbs", "react:heart", "react:laugh", "react:party", "react:coffee", "people", "agentsAtOnce"]);
  });

  it("o pedido não leva nada, e a resposta ignora um número que este app não conhece", () => {
    expect(ClientToServer.parse({ type: "getStats" })).toEqual({ type: "getStats" });
    const stats = { type: "stats", since: 1_000, hours: [{ hour: 500_000, values: { agentMs: 60_000, futuro: 3 } }], older: { talkMs: 5 } };
    expect(ServerToClient.parse(stats)).toEqual({ ...stats, hours: [{ hour: 500_000, values: { agentMs: 60_000 } }] });
  });

  it("recusa número negativo, quebrado ou que não é número", () => {
    for (const bad of [-1, 1.5, "3", null]) {
      expect(ServerToClient.safeParse({ type: "stats", since: 0, hours: [], older: { agentMs: bad } }).success).toBe(false);
    }
    expect(ServerToClient.safeParse({ type: "stats", since: 0, hours: [{ hour: 1.2, values: {} }], older: {} }).success).toBe(false);
  });
});

describe("o painel de números nos mapas prontos (#176)", () => {
  const maps = fileURLToPath(new URL("../../../assets/map/", import.meta.url));
  const names = readdirSync(maps).filter((name) => name.endsWith(".tmj"));

  it("são os 12 mapas", () => expect(names).toHaveLength(12));

  it.each(names)("%s tem um, na parede, e nada em cima dele", (name) => {
    const { props } = parseOfficeMap(JSON.parse(readFileSync(maps + name, "utf8")));
    const panels = props.filter(({ sprite }) => isStatsPiece(sprite));
    expect(panels.length).toBeGreaterThan(0);
    for (const panel of panels) {
      const a = pieceImage(panel);
      const over = props.filter((prop) => {
        const b = pieceImage(prop);
        return prop !== panel && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      });
      expect(over.map(({ sprite }) => sprite)).toEqual([]);
    }
  });

  it("a moldura de madeira é outra opção da mesma peça", () => {
    expect(["dashboard", "dashboard-wood"].map(isStatsPiece)).toEqual([true, true]);
    expect(["whiteboard", "kanban", "tv"].some(isStatsPiece)).toBe(false);
  });
});
