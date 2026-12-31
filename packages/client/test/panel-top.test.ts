import { describe, expect, it } from "vitest";
import { tabsBeside } from "../src/office/panel-top";

describe("o topo de \"Meus agentes\"", () => {
  it("as abas ficam ao lado da cota e do Permitir enquanto cabem inteiras", () => {
    expect(tabsBeside({ tabs: 330, head: 760, aside: 296 })).toBe(true);
    expect(tabsBeside({ tabs: 480, head: 760, aside: 296 })).toBe(false);
  });

  it("sem nada ao lado, usam a linha toda", () => {
    expect(tabsBeside({ tabs: 330, head: 760, aside: 0 })).toBe(false);
  });
});
