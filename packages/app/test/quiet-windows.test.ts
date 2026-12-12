import { describe, expect, it } from "vitest";
import { quietWindows, secondaryArea } from "../src/quiet-windows.js";
import { SpawnFailure } from "../src/agents/spawner.js";
import { quietConsoleLine } from "../src/agents/windows-terminal.js";

const primary = { id: 1, workArea: { x: 0, y: 37, width: 1920, height: 985 } };
const portrait = { id: 2, workArea: { x: 1920, y: -659, width: 1080, height: 1825 } };

describe("janelas quietas dos testes locais (#79)", () => {
  it("só liga com WF_QUIET_WINDOWS=1", () => {
    expect(quietWindows({ WF_QUIET_WINDOWS: "1" })).toBe(true);
    expect(quietWindows({})).toBe(false);
    expect(quietWindows({ WF_QUIET_WINDOWS: "0" })).toBe(false);
  });

  it("a área é a do primeiro monitor que não é o principal", () => {
    expect(secondaryArea([primary, portrait], 1)).toEqual(portrait.workArea);
    expect(secondaryArea([portrait, primary], 1)).toEqual(portrait.workArea);
  });

  it("sem monitor secundário não há área (a janela fica onde o Windows puser, sem ativar)", () => {
    expect(secondaryArea([primary], 1)).toBeNull();
    expect(secondaryArea([], 1)).toBeNull();
  });

  it("o agente abre num console minimizado (start /min), com as partes entre aspas", () => {
    const window = { folder: "C:\\Meu Projeto Á", title: "WorkForces · loja · 123e4567", node: "C:\\node.exe", agentId: "a1", channelId: "c1", resume: true };
    expect(quietConsoleLine(window, "C:\\cli.js")).toBe(
      '"start "WorkForces · loja · 123e4567" /min /d "C:\\Meu Projeto Á" "C:\\node.exe" "C:\\cli.js" claude --agent-id a1 --channel c1 --continue"',
    );
  });

  it("caractere especial do cmd num caminho é recusado", () => {
    for (const folder of ["C:\\a&b", "C:\\100%", 'C:\\a"b', "C:\\a^b", "C:\\a|b"]) {
      const window = { folder, title: "t", node: "n", agentId: "a", channelId: "c", resume: false };
      expect(() => quietConsoleLine(window, "C:\\cli.js")).toThrow(SpawnFailure);
    }
  });
});
